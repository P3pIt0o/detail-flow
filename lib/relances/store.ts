import "server-only"
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm"
import { isOnlineBookingOpen } from "@/lib/booking/online-booking-access"
import { db } from "@/lib/db"
import { canUseFeature } from "@/lib/licensing/enforce"
import {
  bookings,
  businessHours,
  coachHistory,
  companies,
  companyMembers,
  newsletterBlocklist,
  newsletterDeliveries,
  newsletterScheduledCampaigns,
  newsletterSettings,
  relanceAccounts,
  relanceSends,
  services,
  session,
  user,
} from "@/lib/db/schema"
import { normalizeEmail } from "@/lib/newsletter/token"
import type { Blocker, Snapshot } from "./rules"
import type { RelanceStore } from "./run"

/**
 * L168 — Accès base des relances. Lectures de PLATEFORME (cron et super-admin
 * sous requireSuperAdmin) ; toute lecture d'une seule entreprise filtre par
 * `companyId`. Sans la migration : rien n'est envoyé, rien ne casse.
 */

export type RelanceHistoryRow = typeof relanceSends.$inferSelect

/** Table de la migration L168 absente (code Postgres 42P01). */
export function isMissingTable(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null
  return e?.code === "42P01" || e?.cause?.code === "42P01"
}

async function orElse<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (isMissingTable(error)) return fallback
    throw error
  }
}

/** Envois et réglages des relances ; `available: false` sans la migration. */
export async function loadRelanceData(companyId?: number) {
  return orElse(
    async () => {
      const [sends, accounts] = await Promise.all([
        db
          .select()
          .from(relanceSends)
          .where(companyId === undefined ? undefined : eq(relanceSends.companyId, companyId))
          .orderBy(desc(relanceSends.createdAt)),
        db
          .select()
          .from(relanceAccounts)
          .where(companyId === undefined ? undefined : eq(relanceAccounts.companyId, companyId)),
      ])
      return { available: true, sends, accounts }
    },
    { available: false, sends: [] as RelanceHistoryRow[], accounts: [] as (typeof relanceAccounts.$inferSelect)[] },
  )
}

/** Catalogue d'exemple (`seedDemoCompany`, lib/company/provision.ts) : slug et prix d'origine. */
export const DEMO_CATALOGUE: readonly (readonly [string, number])[] = [
  ["lavage-premium", 4900],
  ["interieur-complet", 7900],
  ["detailing-integral", 19900],
]
/** Une prestation d'exemple jamais retarifée n'est pas une prestation du pro. */
const notDemo = sql`(sv."slug", sv."basePriceCents") NOT IN (${sql.join(
  DEMO_CATALOGUE.map(([slug, price]) => sql`(${slug}, ${price})`),
  sql`, `,
)})`

/** État de chaque entreprise (ou d'une seule) : nombre fixe de requêtes, aucune boucle par tenant. */
export async function loadSnapshots(
  companyId?: number,
  data?: Awaited<ReturnType<typeof loadRelanceData>>,
): Promise<Snapshot[]> {
  const one = (column: typeof companies.id | typeof companyMembers.companyId) =>
    companyId === undefined ? undefined : eq(column, companyId)
  const [rows, owners, activity, relance] = await Promise.all([
    db
      .select({
        companyId: companies.id,
        name: companies.name,
        slug: companies.slug,
        status: companies.status,
        bookingMode: companies.bookingMode,
        customSiteKey: companies.customSiteKey,
        createdAt: companies.createdAt,
        serviceCount: sql<number>`(SELECT COUNT(*) FROM ${services} sv WHERE sv."companyId" = "companies"."id" AND ${notDemo})`,
        firstServiceAt: sql<string | null>`(SELECT MIN(sv."createdAt") FROM ${services} sv WHERE sv."companyId" = "companies"."id" AND ${notDemo})`,
        openDays: sql<number>`(SELECT COUNT(*) FROM ${businessHours} h WHERE h."companyId" = "companies"."id" AND h."isOpen")`,
        // Différent des horaires créés par défaut (lib/company/provision.ts : lundi à samedi, 9 h–18 h).
        customHours: sql<boolean>`EXISTS (SELECT 1 FROM ${businessHours} h WHERE h."companyId" = "companies"."id"
          AND (h."isOpen" <> (h."dayOfWeek" <> 0) OR (h."isOpen" AND (h."openTime" <> '09:00' OR h."closeTime" <> '18:00'))))`,
        bookingCount: sql<number>`(SELECT COUNT(*) FROM ${bookings} b WHERE b."companyId" = "companies"."id" AND b."isDemoData" = false)`,
      })
      .from(companies)
      .where(one(companies.id))
      .orderBy(asc(companies.createdAt)),
    db
      .select({
        companyId: companyMembers.companyId,
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerified,
        superAdmin: user.superAdmin,
      })
      .from(companyMembers)
      .innerJoin(user, eq(user.id, companyMembers.userId))
      .where(and(eq(companyMembers.role, "OWNER"), one(companyMembers.companyId)))
      .orderBy(asc(companyMembers.createdAt)),
    db
      .select({ companyId: companyMembers.companyId, last: sql<string>`MAX(${session.updatedAt})` })
      .from(companyMembers)
      .innerJoin(session, eq(session.userId, companyMembers.userId))
      .where(one(companyMembers.companyId))
      .groupBy(companyMembers.companyId),
    data ?? loadRelanceData(companyId),
  ])

  const ownerBy = new Map<number, (typeof owners)[number]>()
  for (const o of owners) if (!ownerBy.has(o.companyId)) ownerBy.set(o.companyId, o)
  const seenBy = new Map(activity.map((a) => [a.companyId, a.last]))
  const accountBy = new Map(relance.accounts.map((a) => [a.companyId, a]))
  const emails = [...ownerBy.values()].map((o) => normalizeEmail(o.email))
  const blocked = new Set(
    emails.length
      ? await orElse(
          async () =>
            (await db.select({ email: newsletterBlocklist.email }).from(newsletterBlocklist).where(inArray(newsletterBlocklist.email, emails))).map(
              (b) => b.email,
            ),
          [] as string[],
        )
      : [],
  )

  // shortcut: une lecture de licence par entreprise sans réservation, à grouper au-delà de quelques centaines.
  const open = await Promise.all(
    rows.map(async (r) => Number(r.bookingCount) === 0 && isOnlineBookingOpen(r, await canUseFeature(r.companyId, "online_booking"))),
  )

  return rows.map((r, i) => {
    const owner = ownerBy.get(r.companyId)
    const account = accountBy.get(r.companyId)
    const lastSession = seenBy.get(r.companyId)
    // Les agrégats SQL bruts reviennent en texte sans fuseau : la base est en UTC.
    const utc = (v: string | Date) => (v instanceof Date ? v : new Date(`${v.replace(" ", "T")}Z`))
    const lastSeen = Math.max(
      r.createdAt.getTime(),
      lastSession ? utc(lastSession).getTime() : 0,
      account?.lastVisitAt?.getTime() ?? 0,
    )
    return {
      companyId: r.companyId,
      name: r.name,
      slug: r.slug,
      status: r.status,
      customSiteKey: r.customSiteKey,
      createdAt: r.createdAt,
      ownerEmail: owner?.email ?? null,
      ownerName: owner?.name ?? null,
      ownerVerified: owner?.emailVerified ?? false,
      ownerSuperAdmin: owner?.superAdmin ?? false,
      // La déconnexion supprime la session : une visite ou des données saisies prouvent aussi l'activation.
      activated: Boolean(lastSession || account?.lastVisitAt) || Number(r.serviceCount) > 0 || Number(r.bookingCount) > 0,
      visitKnown: Boolean(lastSession || account?.lastVisitAt),
      unsubscribed: owner ? blocked.has(normalizeEmail(owner.email)) : false,
      fillRequested: Boolean(account?.fillRequestedAt),
      serviceCount: Number(r.serviceCount),
      firstServiceAt: r.firstServiceAt ? utc(r.firstServiceAt) : null,
      hoursDone: Number(r.openDays) > 0 && (Boolean(r.customHours) || Boolean(account?.hoursSavedAt)),
      bookingCount: Number(r.bookingCount),
      bookingOpen: open[i],
      lastSeenAt: new Date(lastSeen),
      paused: account?.paused ?? false,
      sends: relance.sends
        .filter((s) => s.companyId === r.companyId)
        .map((s) => ({ blocker: s.blocker as Blocker, rank: s.rank, dayKey: s.dayKey, status: s.status })),
    }
  })
}

async function upsertAccount(companyId: number, values: Partial<typeof relanceAccounts.$inferInsert>) {
  await db
    .insert(relanceAccounts)
    .values({ companyId, ...values })
    .onConflictDoUpdate({ target: relanceAccounts.companyId, set: values })
}

export async function setRelancePaused(companyId: number, paused: boolean): Promise<void> {
  await upsertAccount(companyId, { paused })
}

/** Demande « Oui, remplis-les » : nom de l'entreprise si elle vient d'être enregistrée, sinon null. */
export async function recordFillRequest(companyId: number): Promise<{ name: string; email: string | null } | null> {
  const [company] = await db
    .select({ name: companies.name, email: companies.email })
    .from(companies)
    .where(eq(companies.id, companyId))
  if (!company) return null
  const rows = await db
    .insert(relanceAccounts)
    .values({ companyId, fillRequestedAt: new Date() })
    .onConflictDoUpdate({
      target: relanceAccounts.companyId,
      set: { fillRequestedAt: new Date() },
      setWhere: isNull(relanceAccounts.fillRequestedAt),
    })
    .returning({ companyId: relanceAccounts.companyId })
  return rows.length ? company : null
}

/** Visite de l'admin : au plus une écriture par jour. Ne lève jamais (ne casse pas l'espace admin). */
export async function recordAdminVisit(companyId: number): Promise<void> {
  try {
    const now = new Date()
    await db
      .insert(relanceAccounts)
      .values({ companyId, lastVisitAt: now })
      .onConflictDoUpdate({
        target: relanceAccounts.companyId,
        set: { lastVisitAt: now },
        setWhere: or(isNull(relanceAccounts.lastVisitAt), lt(relanceAccounts.lastVisitAt, new Date(now.getTime() - 86_400_000))),
      })
  } catch (error) {
    if (!isMissingTable(error)) console.error("[relances] visite non enregistrée", { companyId })
  }
}

/** Horaires enregistrés par le pro. Ne lève jamais. */
export async function recordHoursSaved(companyId: number): Promise<void> {
  try {
    await upsertAccount(companyId, { hoursSavedAt: new Date() })
  } catch (error) {
    if (!isMissingTable(error)) console.error("[relances] horaires non notés", { companyId })
  }
}

/** Webhook Resend : ouverture ou plainte sur une relance. */
export async function markRelanceByMessageId(messageId: string, change: "complained" | "opened"): Promise<boolean> {
  return orElse(async () => {
    const rows = await db
      .update(relanceSends)
      .set(change === "opened" ? { openedAt: sql`coalesce(${relanceSends.openedAt}, now())` } : { status: "complained" })
      .where(eq(relanceSends.messageId, messageId))
      .returning({ id: relanceSends.id })
    return rows.length > 0
  }, false)
}

/** Envois et plaintes depuis une date (arrêt automatique L109). */
export async function relanceComplaintStats(since: Date): Promise<{ sent: number; complaints: number }> {
  return orElse(
    async () => {
      const [row] = await db
        .select({
          sent: sql<number>`count(*) filter (where ${relanceSends.status} in ('sent','complained'))::int`,
          complaints: sql<number>`count(*) filter (where ${relanceSends.status} = 'complained')::int`,
        })
        .from(relanceSends)
        .where(gte(relanceSends.createdAt, since))
      return { sent: row?.sent ?? 0, complaints: row?.complaints ?? 0 }
    },
    { sent: 0, complaints: 0 },
  )
}

export const relanceStore: RelanceStore = {
  async isSendingEnabled() {
    // Même interrupteur que les nouveautés (L109) ; ligne ou table absente = suspendu.
    return orElse(async () => {
      const [settings] = await db.select().from(newsletterSettings).where(eq(newsletterSettings.id, 1))
      if (!settings || settings.paused) return false
      await db.select({ id: relanceSends.id }).from(relanceSends).limit(1)
      await db.select({ id: relanceAccounts.companyId }).from(relanceAccounts).limit(1)
      return true
    }, false)
  },

  async hasPlannedCampaign(dayKey) {
    const [row] = await db
      .select({ id: newsletterScheduledCampaigns.id })
      .from(newsletterScheduledCampaigns)
      .where(and(eq(newsletterScheduledCampaigns.sendOn, dayKey), ne(newsletterScheduledCampaigns.status, "cancelled")))
      .limit(1)
    return Boolean(row)
  },

  async countSendsOnDay(dayKey) {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(relanceSends)
      .where(eq(relanceSends.dayKey, dayKey))
    return row?.n ?? 0
  },

  async isBlocked(email) {
    const [row] = await db
      .select({ email: newsletterBlocklist.email })
      .from(newsletterBlocklist)
      .where(eq(newsletterBlocklist.email, normalizeEmail(email)))
    return Boolean(row)
  },

  async hadOtherEmail(email, dayKey) {
    const e = normalizeEmail(email)
    const [ticket] = await db
      .select({ id: newsletterDeliveries.id })
      .from(newsletterDeliveries)
      .where(
        and(
          eq(newsletterDeliveries.email, e),
          ne(newsletterDeliveries.status, "failed"),
          or(
            eq(newsletterDeliveries.dayKey, dayKey),
            sql`(${newsletterDeliveries.part2SentAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date = ${dayKey}::date`,
          ),
        ),
      )
      .limit(1)
    if (ticket) return true
    const [relance] = await db
      .select({ id: relanceSends.id })
      .from(relanceSends)
      .where(and(eq(relanceSends.email, e), eq(relanceSends.dayKey, dayKey)))
      .limit(1)
    if (relance) return true
    // Conseil du jour (L110) déjà parti par e-mail aujourd'hui ; migration coach absente = aucun.
    return orElse(async () => {
      const [coach] = await db
        .select({ id: coachHistory.id })
        .from(coachHistory)
        .innerJoin(user, eq(user.id, coachHistory.userId))
        .where(
          and(
            sql`lower(${user.email}) = ${e}`,
            eq(coachHistory.sentChannel, "email"),
            gt(coachHistory.sentAt, new Date(Date.now() - 36 * 3600_000)),
            sql`(${coachHistory.sentAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date = ${dayKey}::date`,
          ),
        )
        .limit(1)
      return Boolean(coach)
    }, false)
  },

  async hasSendForCompany(companyId, dayKey) {
    return orElse(async () => {
      const [row] = await db
        .select({ id: relanceSends.id })
        .from(relanceSends)
        .where(and(eq(relanceSends.companyId, companyId), eq(relanceSends.dayKey, dayKey)))
        .limit(1)
      return Boolean(row)
    }, false)
  },

  loadSnapshots: (companyId) => loadSnapshots(companyId),

  async countBookingsSince(companyId, since) {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(bookings)
      .where(and(eq(bookings.companyId, companyId), eq(bookings.isDemoData, false), gt(bookings.createdAt, since)))
    return row?.n ?? 0
  },

  async claimSend(input) {
    const [row] = await db
      .insert(relanceSends)
      .values({ ...input, email: normalizeEmail(input.email), status: "sending" })
      .onConflictDoNothing({ target: [relanceSends.companyId, relanceSends.blocker, relanceSends.rank] })
      .returning({ id: relanceSends.id })
    return row?.id ?? null
  },

  async finishSend(companyId, id, result) {
    await db
      .update(relanceSends)
      .set({ status: result.ok ? "sent" : "failed", messageId: result.messageId ?? null })
      .where(and(eq(relanceSends.id, id), eq(relanceSends.companyId, companyId)))
  },

  async releaseSend(companyId, id) {
    // Jamais une relance partie : seule une réservation encore « en cours » est rendue.
    await db
      .delete(relanceSends)
      .where(and(eq(relanceSends.id, id), eq(relanceSends.companyId, companyId), eq(relanceSends.status, "sending")))
  },
}
