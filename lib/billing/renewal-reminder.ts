/**
 * DetailFlow — Rappel e-mail 15 jours avant le renouvellement d'un abonnement
 * ANNUEL (L101). Appelé par le cron quotidien `/api/cron/reminders`.
 *
 * Règles :
 * - abonnements `active` facturés à l'année, sans résiliation programmée
 *   (état relu chez Stripe juste avant l'envoi) ;
 * - aucun envoi avec une modification en attente, un échéancier ou une remise ;
 * - échéance dans 15 jours ou moins ;
 * - une seule fois par échéance : identifiant dans `billing_events`, écrit
 *   APRÈS un envoi réussi (un échec d'envoi est réessayé le lendemain) ;
 * - destinataire : l'e-mail de l'entreprise du tenant concerné ;
 * - montant : celui du Price réellement souscrit (390 € ou 490 € ; HT/TTC non précisé dans l'e-mail, convention non tranchée) ; Price non reconnu : aucun envoi.
 * Aucune donnée Stripe Connect. Aucune écriture Stripe.
 */

import type Stripe from "stripe"
import { formatPriceCents } from "@/lib/pricing/plans"
import { resolveAllInYearlyAmountForPriceId } from "./config"
import { parseDetailflowSubscriptionRefs, stripeRefId } from "./subscription-core"

type EnvLike = Record<string, string | undefined>

export const RENEWAL_REMINDER_DAYS = 15
export const RENEWAL_REMINDER_EVENT_TYPE = "detailflow.yearly_renewal_reminder"
const DAY_MS = 24 * 60 * 60 * 1000

export interface RenewalReminderCandidate {
  companyId: number
  email: string | null
  stripeSubscriptionId: string
  stripeCustomerId: string | null
  subscriptionPriceId: string | null
  currentPeriodEnd: Date | null
}

export interface RenewalReminderDeps {
  listCandidates(): Promise<RenewalReminderCandidate[]>
  stripe: { subscriptions: { retrieve(id: string): Promise<Stripe.Subscription> } }
  isSent(eventId: string): Promise<boolean>
  markSent(eventId: string, eventType: string): Promise<void>
  sendEmail(args: { to: string; subject: string; html: string }): Promise<{ ok: boolean }>
  env?: EnvLike
  now?: () => Date
}

export interface RenewalReminderResult {
  candidates: number
  sent: number
  skipped: number
  failed: number
}

/** Échéance future, à 15 jours ou moins. */
export function isWithinRenewalReminderWindow(periodEnd: Date, now: Date): boolean {
  const delta = periodEnd.getTime() - now.getTime()
  return delta > 0 && delta <= RENEWAL_REMINDER_DAYS * DAY_MS
}

/** Une clé par tenant, abonnement et échéance : un seul rappel par échéance. */
export function renewalReminderEventId(companyId: number, subscriptionId: string, periodEnd: Date): string {
  return `detailflow-yearly-renewal-reminder:${companyId}:${subscriptionId}:${Math.floor(periodEnd.getTime() / 1000)}`
}

const formatDate = (date: Date) =>
  date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })

export function buildRenewalReminderEmail(input: { renewalDate: Date; yearlyPriceCents: number }): {
  subject: string
  html: string
} {
  const date = formatDate(input.renewalDate)
  const price = formatPriceCents(input.yearlyPriceCents)
  return {
    subject: `Votre abonnement DetailFlow annuel se renouvelle le ${date}`,
    html: [
      "<p>Bonjour,</p>",
      `<p>Votre abonnement DetailFlow sera renouvelé le ${date} pour un an, au prix de ${price}.</p>`,
      "<p>Vous pouvez le gérer ou le résilier avant cette date depuis « Mon abonnement ».</p>",
      "<p>L&apos;équipe DetailFlow</p>",
    ].join("\n"),
  }
}

function isUsableEmail(value: string | null): value is string {
  return typeof value === "string" && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim())
}

type CheckedRenewal = { periodEnd: Date; yearlyPriceCents: number }

/** Revérifie l'abonnement FRAIS chez Stripe : annuel, actif, non résilié, bon tenant. */
function checkFreshSubscription(
  subscription: Stripe.Subscription,
  candidate: RenewalReminderCandidate,
  env: EnvLike,
): CheckedRenewal | null {
  const refs = parseDetailflowSubscriptionRefs(subscription.metadata)
  if (!refs || refs.companyId !== candidate.companyId) return null
  if (subscription.id !== candidate.stripeSubscriptionId) return null
  if (!candidate.stripeCustomerId || stripeRefId(subscription.customer as string | { id: string } | null) !== candidate.stripeCustomerId) {
    return null
  }
  if (subscription.status !== "active") return null
  if (subscription.cancel_at_period_end === true || (typeof subscription.cancel_at === "number" && subscription.cancel_at > 0)) {
    return null
  }
  // Modification en attente, échéancier ou remise : la date ou le montant annoncés pourraient être faux.
  const { pending_update, schedule, discounts, discount } = subscription as {
    pending_update?: unknown
    schedule?: unknown
    discounts?: unknown[]
    discount?: unknown
  }
  if (pending_update || schedule || discounts?.length || discount) return null
  const items = subscription.items?.data ?? []
  if (items.length !== 1) return null
  const yearlyPriceCents = resolveAllInYearlyAmountForPriceId(items[0].price?.id ?? "", env)
  if (yearlyPriceCents === null) return null
  const periodEndUnix = items[0].current_period_end
  if (typeof periodEndUnix !== "number" || periodEndUnix <= 0) return null
  return { periodEnd: new Date(periodEndUnix * 1000), yearlyPriceCents }
}

export async function processYearlyRenewalReminders(deps: RenewalReminderDeps): Promise<RenewalReminderResult> {
  const env = deps.env ?? process.env
  const now = deps.now?.() ?? new Date()
  const result: RenewalReminderResult = { candidates: 0, sent: 0, skipped: 0, failed: 0 }
  const candidates = await deps.listCandidates()
  result.candidates = candidates.length

  for (const candidate of candidates) {
    try {
      if (!candidate.currentPeriodEnd || !isWithinRenewalReminderWindow(candidate.currentPeriodEnd, now)) {
        result.skipped++
        continue
      }
      if (resolveAllInYearlyAmountForPriceId(candidate.subscriptionPriceId, env) === null || !isUsableEmail(candidate.email)) {
        result.skipped++
        continue
      }

      const fresh = checkFreshSubscription(await deps.stripe.subscriptions.retrieve(candidate.stripeSubscriptionId), candidate, env)
      if (!fresh || !isWithinRenewalReminderWindow(fresh.periodEnd, now)) {
        result.skipped++
        continue
      }
      const eventId = renewalReminderEventId(candidate.companyId, candidate.stripeSubscriptionId, fresh.periodEnd)
      if (await deps.isSent(eventId)) {
        result.skipped++
        continue
      }

      const email = buildRenewalReminderEmail({ renewalDate: fresh.periodEnd, yearlyPriceCents: fresh.yearlyPriceCents })
      const sent = await deps.sendEmail({ to: candidate.email.trim(), subject: email.subject, html: email.html })
      if (!sent.ok) {
        result.failed++
        continue
      }
      await deps.markSent(eventId, RENEWAL_REMINDER_EVENT_TYPE)
      result.sent++
    } catch (error) {
      result.failed++
      console.error(
        `[billing-renewal-reminder] tenant ${candidate.companyId} : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      )
    }
  }
  return result
}
