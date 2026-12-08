import { NextResponse } from "next/server"
import { and, eq, gt, isNotNull, isNull, inArray, lte } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings, settings as settingsTable, companies, smsCredits } from "@/lib/db/schema"
import { sendReminderEmail } from "@/lib/email/notifications"
import { sendSms, allocateDeltaToTenant } from "@/lib/sms/send"
import { grantMonthlyAndAllocate } from "@/lib/sms/allocation-core"
import { reserveSmsReminder, releaseSmsReminder, confirmSmsDebit, ensureMonthlySmsGrant } from "@/lib/sms/credits"
import { renderSmsTemplate, SMS_DEFAULT_TEMPLATE, SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"
import { canUseFeature } from "@/lib/licensing/enforce"
import { cleanupOrphanQuotePhotos } from "@/lib/quote-photos/server"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { processClientEmailReminders } from "@/lib/notifications/client-reminders"

// Toujours dynamique : ne jamais mettre en cache l'exécution du cron.
export const dynamic = "force-dynamic"

/**
 * Rappel automatique de RDV.
 *
 * Déclenché quotidiennement par le cron Vercel (voir vercel.json). Envoie un
 * email de rappel pour chaque réservation CONFIRMÉE dont le RDV a lieu le
 * lendemain et dont le rappel n'a pas encore été envoyé.
 *
 * Sécurité : en production, Vercel Cron ajoute l'en-tête
 * `Authorization: Bearer <CRON_SECRET>`. On refuse toute requête sans ce jeton ;
 * sans CRON_SECRET configuré, la route est fermée (503, fail-closed).
 */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied

  // Renvoie la date à J+n au format YYYY-MM-DD (colonne `date` de type date).
  const dateInDays = (days: number) => {
    const dt = new Date()
    dt.setDate(dt.getDate() + days)
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, "0")
    const d = String(dt.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
  }

  // Date du lendemain (rappel email : toujours à 24 h).
  const target = dateInDays(1)

  // Rappel EMAIL AU CLIENT (historique, J+1) — distinct du rappel AU PROFESSIONNEL
  // du LOT D (/api/cron/notifications). Protégé par `email_reminders`, évalué
  // une fois par companyId (voir lib/notifications/client-reminders.ts).
  const emailPass = await processClientEmailReminders({
    listDue: () =>
      db
        .select({ id: bookings.id, companyId: bookings.companyId })
        .from(bookings)
        .where(
          and(
            eq(bookings.date, target),
            eq(bookings.status, "confirmed"),
            isNull(bookings.reminderSentAt),
          ),
        ),
    canUseFeature: (companyId, key) => canUseFeature(companyId, key),
    sendReminder: (bookingId) => sendReminderEmail(bookingId),
    markSent: async (bookingId, companyId) => {
      await db
        .update(bookings)
        .set({ reminderSentAt: new Date() })
        .where(
          and(
            eq(bookings.id, bookingId),
            eq(bookings.companyId, companyId),
            eq(bookings.status, "confirmed"),
            isNull(bookings.reminderSentAt),
          ),
        )
    },
  })
  const due = { length: emailPass.candidates }
  const sent = emailPass.sent

  /* ------------------------------ Rappels SMS ------------------------------ */
  // Une passe indépendante : chaque entreprise choisit son délai (24 h ou 48 h)
  // et n'envoie que si la fonctionnalité est activée ET le solde > 0. Le débit
  // du solde ET le marquage smsReminderSentAt sont atomiques/uniques par RDV
  // (protection anti double-envoi), et le SMS n'est jamais tenté deux fois.
  // Attribution mensuelle incluse (PRO = 20 SMS), idempotente par mois civil.
  // Une erreur sur un tenant n'interrompt jamais la passe.
  let smsMonthlyGranted = 0
  try {
    const grantPlans = Object.entries(SMS_MONTHLY_INCLUDED_BY_PLAN)
      .filter(([, n]) => n > 0)
      .map(([plan]) => plan)
    const eligible = grantPlans.length
      ? await db
          .select({ id: companies.id })
          .from(companies)
          .where(inArray(companies.licensePlan, grantPlans as never[]))
      : []
    for (const c of eligible) {
      try {
        const r = await grantMonthlyAndAllocate(c.id, {
          grant: ensureMonthlySmsGrant,
          hasSubAccount: async (id) => {
            const [row] = await db
              .select({ sub: smsCredits.allmysmsSubLogin })
              .from(smsCredits)
              .where(eq(smsCredits.companyId, id))
              .limit(1)
            return !!row?.sub
          },
          allocate: allocateDeltaToTenant,
        })
        if (r.granted) smsMonthlyGranted += 1
      } catch (e) {
        console.error("[cron] grant SMS mensuel échoué:", c.id, e instanceof Error ? e.message : e)
      }
    }
  } catch (e) {
    console.error("[cron] passe grant SMS mensuel échouée:", e instanceof Error ? e.message : e)
  }

  let smsSent = 0
  let smsSkippedNoCredit = 0
  let smsFailed = 0
  for (const offset of [24, 48]) {
    const smsTarget = dateInDays(offset / 24)
    // Entreprises ayant activé le rappel SMS pour CE délai.
    const enabledSettings = await db
      .select({ companyId: settingsTable.companyId, template: settingsTable.smsReminderTemplate })
      .from(settingsTable)
      .where(
        and(
          eq(settingsTable.smsRemindersEnabled, true),
          eq(settingsTable.smsReminderOffsetHours, offset),
        ),
      )
    if (enabledSettings.length === 0) continue

    // Contrôle de licence (feature sms) — évalué UNE SEULE FOIS par companyId
    // (pas par booking). Un tenant avec licence explicite SANS sms est ignoré :
    // aucun SMS, aucun débit de crédit, aucun smsReminderSentAt posé. LEGACY
    // (licensePlan = NULL) => autorisé, comportement historique inchangé. Les
    // rappels EMAIL ci-dessus ne sont pas concernés (feature automations non plus).
    const smsAllowed = await Promise.all(
      enabledSettings.map((s) => canUseFeature(s.companyId, "sms")),
    )
    const licensedSettings = enabledSettings.filter((_, i) => smsAllowed[i])
    if (licensedSettings.length === 0) continue

    const tmplByCompany = new Map(licensedSettings.map((s) => [s.companyId, s.template]))
    const companyIds = licensedSettings.map((s) => s.companyId)

    const nameById = new Map(
      (
        await db
          .select({ id: companies.id, name: companies.name })
          .from(companies)
          .where(inArray(companies.id, companyIds))
      ).map((c) => [c.id, c.name]),
    )

    // RDV confirmés à J+offset, non encore rappelés par SMS, des tenants concernés.
    const dueSms = await db
      .select({
        id: bookings.id,
        companyId: bookings.companyId,
        customerName: bookings.customerName,
        customerPhone: bookings.customerPhone,
        date: bookings.date,
        startTime: bookings.startTime,
      })
      .from(bookings)
      .where(
        and(
          eq(bookings.date, smsTarget),
          eq(bookings.status, "confirmed"),
          isNull(bookings.smsReminderSentAt),
          inArray(bookings.companyId, companyIds),
        ),
      )

    for (const b of dueSms) {
      if (!b.customerPhone) continue
      // 1) Réservation anti-doublon + garde solde (SANS débit) : marque le RDV
      //    seulement s'il est encore confirmé et si le solde > 0.
      const reserved = await reserveSmsReminder(b.companyId, b.id)
      if (!reserved.ok) {
        if (reserved.reason === "no_credit") smsSkippedNoCredit += 1
        continue // déjà envoyé/annulé, solde nul, ou erreur -> on n'envoie pas
      }
      // 2) Envoi réel via AllMySMS.
      const message = renderSmsTemplate(tmplByCompany.get(b.companyId) || SMS_DEFAULT_TEMPLATE, {
        prenom: (b.customerName || "").trim().split(/\s+/)[0] || "",
        entreprise: nameById.get(b.companyId) || "",
        date: b.date,
        heure: b.startTime,
      })
      const result = await sendSms({ to: b.customerPhone, message, companyId: b.companyId })
      // 3) Débit UNIQUEMENT si l'envoi a réussi ; sinon on relâche la réservation
      //    (aucun crédit retiré, RDV de nouveau éligible au prochain passage).
      if (result.ok) {
        await confirmSmsDebit(b.companyId)
        smsSent += 1
      } else {
        await releaseSmsReminder(b.companyId, b.id)
        smsFailed += 1
      }
    }
  }

  // Nettoyage best-effort des photos de devis téléversées mais jamais associées
  // (réutilise ce cron quotidien, pas de nouveau planificateur).
  const orphanCleanup = await cleanupOrphanQuotePhotos()

  // Abonnements clients : isolé — une panne ici n'affecte jamais Booking/SMS.
  let customerSubscriptionNotifications: unknown = null
  try {
    const { processCustomerSubscriptionNotifications } = await import("@/lib/customer-subscriptions/notifications")
    const { sendEmail } = await import("@/lib/email/send")
    customerSubscriptionNotifications = await processCustomerSubscriptionNotifications(db, (args) => sendEmail(args as never))
  } catch (error) {
    console.error("[customer-subscriptions] notifications failed", { code: (error as { code?: string })?.code ?? "unknown" })
    customerSubscriptionNotifications = { ok: false }
  }

  // Rappel 15 jours avant le renouvellement d'un abonnement DetailFlow ANNUEL (L101).
  // Isolé : une panne ici n'affecte ni les rappels de RDV ni les SMS.
  let yearlyRenewalReminders: unknown = null
  try {
    const { processYearlyRenewalReminders } = await import("@/lib/billing/renewal-reminder")
    const { listAllInYearlyPriceIds } = await import("@/lib/billing/config")
    const { createPgSubscriptionStore } = await import("@/lib/billing/subscription-server")
    const { getStripe } = await import("@/lib/payments/stripe-client")
    const { sendEmail } = await import("@/lib/email/send")
    const yearlyPriceIds = listAllInYearlyPriceIds()
    if (yearlyPriceIds.length === 0) {
      console.warn("[cron/reminders] Aucun Price annuel configuré : aucun rappel de renouvellement envoyé.")
    }
    const store = createPgSubscriptionStore()
    yearlyRenewalReminders =
      yearlyPriceIds.length === 0
        ? { candidates: 0, sent: 0, skipped: 0, failed: 0 }
        : await processYearlyRenewalReminders({
            listCandidates: async () => {
              const now = new Date()
              const horizon = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000)
              return db
                .select({
                  companyId: companies.id,
                  email: companies.email,
                  stripeSubscriptionId: companies.stripeSubscriptionId,
                  stripeCustomerId: companies.stripeCustomerId,
                  subscriptionPriceId: companies.subscriptionPriceId,
                  currentPeriodEnd: companies.currentPeriodEnd,
                })
                .from(companies)
                .where(
                  and(
                    eq(companies.billingMode, "subscription"),
                    eq(companies.subscriptionStatus, "active"),
                    eq(companies.cancelAtPeriodEnd, false),
                    isNotNull(companies.stripeSubscriptionId),
                    inArray(companies.subscriptionPriceId, yearlyPriceIds),
                    gt(companies.currentPeriodEnd, now),
                    lte(companies.currentPeriodEnd, horizon),
                  ),
                )
                .then((rows) => rows.map((r) => ({ ...r, stripeSubscriptionId: r.stripeSubscriptionId ?? "" })))
            },
            stripe: getStripe() as unknown as {
              subscriptions: { retrieve(id: string): Promise<import("stripe").Stripe.Subscription> }
            },
            isSent: (eventId) => store.isEventProcessed(eventId),
            markSent: (eventId, eventType) => store.markEventProcessed(eventId, eventType),
            // Un envoi ignoré (Resend non configuré) n'est pas un envoi : réessayé au prochain passage.
            sendEmail: async (args) => {
              const r = await sendEmail(args)
              return { ok: r.ok && !r.skipped }
            },
          })
  } catch (error) {
    console.error("[billing-renewal-reminder] passe échouée", error instanceof Error ? error.message : "inconnue")
    yearlyRenewalReminders = { ok: false }
  }

  return NextResponse.json({
    yearlyRenewalReminders,
    customerSubscriptionNotifications,
    ok: true,
    date: target,
    candidates: due.length,
    sent,
    smsSent,
    smsSkippedNoCredit,
    smsFailed,
    orphanPhotosDeleted: orphanCleanup.deleted,
  })
}
