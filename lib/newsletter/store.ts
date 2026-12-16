import "server-only"
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  betaLeads,
  companies,
  companyMembers,
  newsletterBlocklist,
  newsletterCampaigns,
  newsletterContacts,
  newsletterDeliveries,
  newsletterScheduledCampaigns,
  newsletterSettings,
  newsletterWebhookEvents,
  platformWeeklyNews,
  user,
} from "@/lib/db/schema"
import { getRecentPlatformPost } from "@/lib/blog/platform"
import {
  isoWeekKey,
  WEEKLY_NEWS_STATUSES,
  type WeeklyNewsInput,
  type WeeklyNewsRecord,
  type WeeklyNewsStatus,
} from "@/lib/platform-content/weekly-news"
import { canUseFeature } from "@/lib/licensing/enforce"
import { listVisibleOffers } from "@/lib/shop/store"
import { weekBounds, type CampaignKind, type CampaignRow, type NewsletterStore, type ScheduledCampaign } from "./campaign"
import type { CampaignInput } from "./conseils"
import type { ImportedContact } from "./csv"
import { newsIdsInEmail } from "./news"
import type { BlockReason } from "./recipients"
import type { NewsletterItem } from "./template"
import { normalizeEmail } from "./token"
import type { WebhookStore } from "./webhook"

/**
 * L109 — Accès base de la newsletter. Tables de PLATEFORME (aucun companyId) :
 * appelé uniquement par le passage horaire, le webhook Resend, la désinscription
 * par jeton et les actions super-admin (requireSuperAdmin).
 */

const toCampaign = (r: typeof newsletterCampaigns.$inferSelect): CampaignRow => ({
  id: r.id,
  sendDate: r.sendDate,
  subject: r.subject,
  newsIds: Array.isArray(r.newsIds) ? (r.newsIds as string[]) : [],
  items: Array.isArray(r.items) ? (r.items as NewsletterItem[]) : [],
  status: r.status === "done" ? "done" : "sending",
  kind: (r.kind === "campagne" ? r.kind : "nouveautes") as CampaignKind,
  adviceId: r.adviceId ?? null,
})

export const newsletterStore: NewsletterStore & WebhookStore = {
  async getSettings() {
    const [row] = await db
      .select({ paused: newsletterSettings.paused, updatedAt: newsletterSettings.updatedAt })
      .from(newsletterSettings)
      .where(eq(newsletterSettings.id, 1))
    // Ligne absente = suspendu (prudence).
    return { paused: row ? row.paused : true, since: row?.updatedAt ?? null }
  },

  async countFailureStreak(campaignId, since) {
    const rows = await db
      .select({ status: newsletterDeliveries.status, updatedAt: newsletterDeliveries.updatedAt })
      .from(newsletterDeliveries)
      .where(and(eq(newsletterDeliveries.campaignId, campaignId), ne(newsletterDeliveries.status, "sending")))
      .orderBy(desc(newsletterDeliveries.id))
      .limit(20)
    const end = rows.findIndex((r) => r.status !== "failed" || (since !== null && r.updatedAt <= since))
    return end === -1 ? rows.length : end
  },

  async hasSuccessfulDelivery(campaignId) {
    const [row] = await db
      .select({ id: newsletterDeliveries.id })
      .from(newsletterDeliveries)
      .where(and(eq(newsletterDeliveries.campaignId, campaignId), inArray(newsletterDeliveries.status, ["sent", "complained", "bounced"])))
      .limit(1)
    return Boolean(row)
  },

  async releaseFailedDeliveries(campaignId) {
    await db
      .delete(newsletterDeliveries)
      .where(and(eq(newsletterDeliveries.campaignId, campaignId), eq(newsletterDeliveries.status, "failed")))
  },

  async countDeliveriesOnDay(dayKey) {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(newsletterDeliveries)
      .where(eq(newsletterDeliveries.dayKey, dayKey))
    return row?.n ?? 0
  },

  async countSendDaysBefore(dayKey) {
    const [row] = await db
      .select({ n: sql<number>`count(distinct ${newsletterDeliveries.dayKey})::int` })
      .from(newsletterDeliveries)
      .where(and(lt(newsletterDeliveries.dayKey, dayKey), ne(newsletterDeliveries.status, "failed")))
    return row?.n ?? 0
  },

  async listOpenCampaigns() {
    const rows = await db
      .select()
      .from(newsletterCampaigns)
      .where(eq(newsletterCampaigns.status, "sending"))
      .orderBy(asc(newsletterCampaigns.sendDate))
    return rows.map(toCampaign)
  },

  async listSentNewsIds() {
    // Seules les campagnes « nouveautés » marquent des nouveautés envoyées.
    const rows = await db
      .select({ newsIds: newsletterCampaigns.newsIds })
      .from(newsletterCampaigns)
      .where(eq(newsletterCampaigns.kind, "nouveautes"))
    return rows.flatMap((r) => (Array.isArray(r.newsIds) ? (r.newsIds as string[]) : []))
  },

  async createCampaign(input) {
    const [row] = await db
      .insert(newsletterCampaigns)
      .values({
        sendDate: input.sendDate,
        subject: input.subject,
        newsIds: input.newsIds,
        items: input.items,
        kind: input.kind ?? "nouveautes",
        adviceId: input.adviceId ?? null,
      })
      .onConflictDoNothing({ target: newsletterCampaigns.sendDate })
      .returning()
    return row ? toCampaign(row) : null
  },

  async hasTicketOn(dayKey) {
    const [row] = await db
      .select({ id: newsletterCampaigns.id })
      .from(newsletterCampaigns)
      .where(and(eq(newsletterCampaigns.sendDate, dayKey), eq(newsletterCampaigns.kind, "nouveautes")))
      .limit(1)
    return Boolean(row)
  },

  async listSentAdviceIds() {
    const rows = await db
      .select({ adviceId: newsletterCampaigns.adviceId })
      .from(newsletterCampaigns)
      .where(eq(newsletterCampaigns.kind, "nouveautes"))
      .orderBy(asc(newsletterCampaigns.sendDate))
    return rows.flatMap((r) => (r.adviceId ? [r.adviceId] : []))
  },

  async findDueScheduled(dayKey): Promise<ScheduledCampaign | null> {
    const [row] = await db
      .select()
      .from(newsletterScheduledCampaigns)
      .where(and(lte(newsletterScheduledCampaigns.sendOn, dayKey), eq(newsletterScheduledCampaigns.status, "scheduled")))
      .orderBy(asc(newsletterScheduledCampaigns.sendOn), asc(newsletterScheduledCampaigns.id))
      .limit(1)
    return row ?? null
  },

  async claimScheduled(id) {
    // Table propre à la plateforme (newsletter DetailFlow, sans companyId) : pas de filtre tenant.
    const rows = await db
      .update(newsletterScheduledCampaigns)
      .set({ status: "sent" })
      .where(and(eq(newsletterScheduledCampaigns.id, id), eq(newsletterScheduledCampaigns.status, "scheduled")))
      .returning({ id: newsletterScheduledCampaigns.id })
    return rows.length > 0
  },

  async releaseScheduled(id) {
    // Table propre à la plateforme (newsletter DetailFlow, sans companyId) : pas de filtre tenant.
    await db
      .update(newsletterScheduledCampaigns)
      .set({ status: "scheduled" })
      .where(and(eq(newsletterScheduledCampaigns.id, id), eq(newsletterScheduledCampaigns.status, "sent")))
  },

  async listPartnerOffers(dayKey) {
    try {
      return (await listVisibleOffers(dayKey)).flatMap((o) =>
        o.promoCode ? [{ partnerName: o.partnerName, name: o.name, promoCode: o.promoCode, url: o.url }] : [],
      )
    } catch (e) {
      // Boutique absente ou illisible : le ticket part sans la section.
      console.error("[newsletter] offres partenaires illisibles", { code: (e as { code?: string })?.code ?? "unknown" })
      return []
    }
  },

  getReadyWeeklyNews,
  markWeeklyNewsSent,
  getRecentBlogPost: getRecentPlatformPost,

  async canUseFeature(companyId, key) {
    return canUseFeature(companyId, key).catch(() => false)
  },

  async weekSendCounts(fromDay, toDay, excludeCampaignId) {
    const rows = await db
      // Un ticket « 2/2 » parti compte comme un envoi de plus.
      .select({ email: newsletterDeliveries.email, n: sql<number>`(count(*) + count(${newsletterDeliveries.part2SentAt}))::int` })
      .from(newsletterDeliveries)
      .where(
        and(
          gte(newsletterDeliveries.dayKey, fromDay),
          lte(newsletterDeliveries.dayKey, toDay),
          ne(newsletterDeliveries.status, "failed"),
          ne(newsletterDeliveries.campaignId, excludeCampaignId),
        ),
      )
      .groupBy(newsletterDeliveries.email)
    return new Map(rows.map((r) => [r.email, r.n]))
  },

  async completeCampaign(id) {
    await db
      .update(newsletterCampaigns)
      .set({ status: "done", completedAt: new Date() })
      .where(eq(newsletterCampaigns.id, id))
  },

  async loadAudience() {
    const [accounts, leads, imported, blocked] = await Promise.all([
      db
        .selectDistinct({
          email: user.email,
          name: user.name,
          emailVerified: user.emailVerified,
          superAdmin: user.superAdmin,
          companyName: companies.name,
          companyId: companies.id,
        })
        .from(companyMembers)
        .innerJoin(user, eq(user.id, companyMembers.userId))
        .innerJoin(companies, eq(companies.id, companyMembers.companyId))
        .where(eq(companyMembers.role, "OWNER")),
      db
        .select({ email: betaLeads.email, contactName: betaLeads.contactName, phone: betaLeads.phone, status: betaLeads.status })
        .from(betaLeads),
      db
        .select({
          email: newsletterContacts.email,
          firstName: newsletterContacts.firstName,
          country: newsletterContacts.country,
          consent: newsletterContacts.consent,
          source: newsletterContacts.source,
        })
        .from(newsletterContacts),
      db.select({ email: newsletterBlocklist.email, reason: newsletterBlocklist.reason }).from(newsletterBlocklist),
    ])
    return {
      accounts,
      betaLeads: leads,
      imported,
      blocked: new Map(blocked.map((b) => [normalizeEmail(b.email), b.reason as BlockReason])),
    }
  },

  async listCampaignEmails(campaignId) {
    const rows = await db
      .select({ email: newsletterDeliveries.email })
      .from(newsletterDeliveries)
      .where(eq(newsletterDeliveries.campaignId, campaignId))
    return new Set(rows.map((r) => r.email))
  },

  async claimDelivery({ campaignId, email, dayKey }) {
    const [row] = await db
      .insert(newsletterDeliveries)
      .values({ campaignId, email: normalizeEmail(email), dayKey, status: "sending" })
      .onConflictDoNothing({ target: [newsletterDeliveries.campaignId, newsletterDeliveries.email] })
      .returning({ id: newsletterDeliveries.id })
    return row?.id ?? null
  },

  async finishDelivery(id, result) {
    await db
      .update(newsletterDeliveries)
      .set({ status: result.ok ? "sent" : "failed", messageId: result.messageId ?? null, updatedAt: new Date() })
      .where(eq(newsletterDeliveries.id, id))
  },

  async releaseDelivery(id) {
    // Jamais une ligne déjà envoyée : seule une réservation en échec est rendue.
    await db
      .delete(newsletterDeliveries)
      .where(and(eq(newsletterDeliveries.id, id), eq(newsletterDeliveries.status, "failed")))
  },

  // --- Ticket « 2/2 » ------------------------------------------------------
  async listPart2Pending(campaignId) {
    // Seules les lignes « envoyées » (ni plainte, ni échec) dont le ticket 2/2 n'est pas encore réservé.
    return db
      .select({ id: newsletterDeliveries.id, email: newsletterDeliveries.email, sentAt: newsletterDeliveries.updatedAt })
      .from(newsletterDeliveries)
      .where(
        and(
          eq(newsletterDeliveries.campaignId, campaignId),
          eq(newsletterDeliveries.status, "sent"),
          isNull(newsletterDeliveries.part2SentAt),
        ),
      )
      .orderBy(asc(newsletterDeliveries.id))
  },

  async claimPart2(id) {
    // Réservation atomique : un second passage concurrent ne la remporte pas (pas de doublon du 2/2).
    const rows = await db
      .update(newsletterDeliveries)
      .set({ part2SentAt: new Date() })
      .where(and(eq(newsletterDeliveries.id, id), eq(newsletterDeliveries.status, "sent"), isNull(newsletterDeliveries.part2SentAt)))
      .returning({ id: newsletterDeliveries.id })
    return rows.length > 0
  },

  async finishPart2(id, messageId) {
    await db.update(newsletterDeliveries).set({ part2MessageId: messageId ?? null }).where(eq(newsletterDeliveries.id, id))
  },

  // --- Webhook ------------------------------------------------------------
  async recordWebhookEvent(id, type) {
    const rows = await db
      .insert(newsletterWebhookEvents)
      .values({ id: id.slice(0, 200), type })
      .onConflictDoNothing({ target: newsletterWebhookEvents.id })
      .returning({ id: newsletterWebhookEvents.id })
    return rows.length > 0
  },

  async forgetWebhookEvent(id) {
    await db.delete(newsletterWebhookEvents).where(eq(newsletterWebhookEvents.id, id.slice(0, 200)))
  },

  async blockEmail(email, reason) {
    await blockAddress(email, reason)
  },

  async markDeliveryByMessageId(messageId, change) {
    const rows = await db
      .update(newsletterDeliveries)
      .set(
        change === "opened"
          ? { openedAt: sql`coalesce(${newsletterDeliveries.openedAt}, now())`, updatedAt: new Date() }
          : { status: "complained", updatedAt: new Date() },
      )
      // Le ticket 2/2 a son propre identifiant Resend : plainte et ouverture y sont rattachées aussi.
      .where(or(eq(newsletterDeliveries.messageId, messageId), eq(newsletterDeliveries.part2MessageId, messageId)))
      .returning({ id: newsletterDeliveries.id })
    return rows.length > 0
  },

  async complaintStats(sinceDays) {
    const since = new Date(Date.now() - sinceDays * 24 * 3600 * 1000)
    const [row] = await db
      .select({
        sent: sql<number>`count(*) filter (where ${newsletterDeliveries.status} in ('sent','complained'))::int`,
        complaints: sql<number>`count(*) filter (where ${newsletterDeliveries.status} = 'complained')::int`,
      })
      .from(newsletterDeliveries)
      .where(gte(newsletterDeliveries.createdAt, since))
    return { sent: row?.sent ?? 0, complaints: row?.complaints ?? 0 }
  },

  async pause(reason) {
    await setNewsletterPaused(true, reason)
  },
}

/** Bloque une adresse pour toujours. Une désinscription ne remplace pas un rebond/une plainte déjà notés. */
export async function blockAddress(email: string, reason: BlockReason): Promise<void> {
  const e = normalizeEmail(email)
  if (!e) return
  if (reason === "unsubscribed") {
    await db.insert(newsletterBlocklist).values({ email: e, reason }).onConflictDoNothing({ target: newsletterBlocklist.email })
  } else {
    await db
      .insert(newsletterBlocklist)
      .values({ email: e, reason })
      .onConflictDoUpdate({ target: newsletterBlocklist.email, set: { reason } })
  }
}

/** Désinscription par jeton : blocage + rattachement au dernier envoi reçu (journal). */
export async function unsubscribeAddress(email: string): Promise<void> {
  const e = normalizeEmail(email)
  await blockAddress(e, "unsubscribed")
  const [last] = await db
    .select({ id: newsletterDeliveries.id })
    .from(newsletterDeliveries)
    .where(and(eq(newsletterDeliveries.email, e), isNull(newsletterDeliveries.unsubscribedAt)))
    .orderBy(desc(newsletterDeliveries.createdAt))
    .limit(1)
  if (last) {
    await db.update(newsletterDeliveries).set({ unsubscribedAt: new Date() }).where(eq(newsletterDeliveries.id, last.id))
  }
}

export async function setNewsletterPaused(paused: boolean, reason: string | null): Promise<void> {
  await db
    .insert(newsletterSettings)
    .values({ id: 1, paused, pausedReason: reason, updatedAt: new Date() })
    .onConflictDoUpdate({ target: newsletterSettings.id, set: { paused, pausedReason: reason, updatedAt: new Date() } })
}

/** Réglage pour le super-admin ; `available: false` si la migration n'est pas appliquée. */
export async function readNewsletterSettings(): Promise<{ available: boolean; paused: boolean; reason: string | null }> {
  try {
    const [row] = await db.select().from(newsletterSettings).where(eq(newsletterSettings.id, 1))
    return { available: true, paused: row ? row.paused : true, reason: row?.pausedReason ?? null }
  } catch {
    return { available: false, paused: true, reason: null }
  }
}

/** Import CSV : ajoute ou met à jour. Ne touche JAMAIS la liste de blocage (réimporter ne réabonne pas). */
export async function importNewsletterContacts(rows: ImportedContact[]): Promise<{ added: number; updated: number }> {
  if (!rows.length) return { added: 0, updated: 0 }
  let added = 0
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500)
    const existing = await db
      .select({ email: newsletterContacts.email })
      .from(newsletterContacts)
      .where(inArray(newsletterContacts.email, chunk.map((r) => r.email)))
    const known = new Set(existing.map((r) => r.email))
    added += chunk.filter((r) => !known.has(r.email)).length
    await db
      .insert(newsletterContacts)
      .values(chunk.map((r) => ({ ...r, updatedAt: new Date() })))
      .onConflictDoUpdate({
        target: newsletterContacts.email,
        set: {
          firstName: sql`excluded."firstName"`,
          company: sql`excluded."company"`,
          country: sql`excluded."country"`,
          consent: sql`excluded."consent"`,
          source: sql`excluded."source"`,
          updatedAt: new Date(),
        },
      })
  }
  return { added, updated: rows.length - added }
}

export type JournalRow = {
  id: number
  sendDate: string
  newsIds: string[]
  kind: string
  subject: string
  status: string
  sent: number
  failed: number
  bounced?: number
  opened: number
  unsubscribed: number
  adviceId: string | null
}

export async function listNewsletterJournal(limit = 20): Promise<JournalRow[]> {
  const rows = await db
    .select({
      id: newsletterCampaigns.id,
      sendDate: newsletterCampaigns.sendDate,
      newsIds: newsletterCampaigns.newsIds,
      kind: newsletterCampaigns.kind,
      subject: newsletterCampaigns.subject,
      items: newsletterCampaigns.items,
      adviceId: newsletterCampaigns.adviceId,
      status: newsletterCampaigns.status,
      sent: sql<number>`count(${newsletterDeliveries.id}) filter (where ${newsletterDeliveries.status} in ('sent','complained'))::int`,
      failed: sql<number>`count(${newsletterDeliveries.id}) filter (where ${newsletterDeliveries.status} in ('failed','sending'))::int`,
      bounced: sql<number>`count(${newsletterDeliveries.id}) filter (where ${newsletterDeliveries.status} = 'bounced')::int`,
      opened: sql<number>`count(${newsletterDeliveries.openedAt})::int`,
      unsubscribed: sql<number>`count(${newsletterDeliveries.unsubscribedAt})::int`,
    })
    .from(newsletterCampaigns)
    .leftJoin(newsletterDeliveries, eq(newsletterDeliveries.campaignId, newsletterCampaigns.id))
    .groupBy(newsletterCampaigns.id)
    .orderBy(desc(newsletterCampaigns.sendDate))
    .limit(limit)
  return rows.map(({ items, ...r }) => ({
    ...r,
    newsIds: newsIdsInEmail(Array.isArray(r.newsIds) ? (r.newsIds as string[]) : [], Array.isArray(items) ? (items as NewsletterItem[]).filter((i) => !i.block).length : 0),
  }))
}

/* L169 — Campagnes planifiées (super-admin uniquement, voir app/super-admin/nouveautes/actions.ts). */

export async function listScheduledCampaigns(): Promise<(CampaignInput & { id: number; status: string })[]> {
  return db.select().from(newsletterScheduledCampaigns).orderBy(desc(newsletterScheduledCampaigns.sendOn)).limit(20)
}

export async function createScheduledCampaign(input: CampaignInput): Promise<void> {
  await db.insert(newsletterScheduledCampaigns).values(input)
}

/** « date » : jour déjà pris ; « semaine » : une autre campagne (planifiée ou envoyée) la même semaine. */
export async function findCampaignConflict(sendOn: string): Promise<"date" | "semaine" | null> {
  const [sent] = await db
    .select({ id: newsletterCampaigns.id })
    .from(newsletterCampaigns)
    .where(eq(newsletterCampaigns.sendDate, sendOn))
    .limit(1)
  if (sent) return "date"
  const { from, to } = weekBounds(sendOn)
  const rows = await db
    .select({ sendOn: newsletterScheduledCampaigns.sendOn })
    .from(newsletterScheduledCampaigns)
    .where(
      and(
        gte(newsletterScheduledCampaigns.sendOn, from),
        lte(newsletterScheduledCampaigns.sendOn, to),
        ne(newsletterScheduledCampaigns.status, "cancelled"),
      ),
    )
  if (rows.some((r) => r.sendOn === sendOn)) return "date"
  return rows.length ? "semaine" : null
}

/** Annule une campagne tant qu'elle n'est pas partie ; false si déjà envoyée ou annulée. */
export async function cancelScheduledCampaign(id: number): Promise<boolean> {
  // Table propre à la plateforme (newsletter DetailFlow, sans companyId) : pas de filtre tenant.
  const rows = await db
    .update(newsletterScheduledCampaigns)
    .set({ status: "cancelled" })
    .where(and(eq(newsletterScheduledCampaigns.id, id), eq(newsletterScheduledCampaigns.status, "scheduled")))
    .returning({ id: newsletterScheduledCampaigns.id })
  return rows.length > 0
}

export async function countSendDaysSoFar(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${newsletterDeliveries.dayKey})::int` })
    .from(newsletterDeliveries)
    .where(ne(newsletterDeliveries.status, "failed"))
  return row?.n ?? 0
}

/* L187 — « L'actu du detailing » : table de la plateforme (sans companyId), écrite par l'API de l'outil de contenu
   (secret) et par le super-admin. Une seule actu « prete » par semaine ISO (index unique partiel). */

const toWeeklyNews = (r: typeof platformWeeklyNews.$inferSelect): WeeklyNewsRecord => ({
  id: r.id,
  week: r.week,
  title: r.title,
  summary: r.summary,
  sourceName: r.sourceName,
  sourceUrl: r.sourceUrl,
  tool: r.toolName && r.toolText && r.toolUrl ? { name: r.toolName, text: r.toolText, url: r.toolUrl } : null,
  status: (WEEKLY_NEWS_STATUSES as readonly string[]).includes(r.status) ? (r.status as WeeklyNewsStatus) : "retiree",
})

export async function getReadyWeeklyNews(week: string): Promise<WeeklyNewsRecord | null> {
  const [row] = await db
    .select()
    .from(platformWeeklyNews)
    .where(and(eq(platformWeeklyNews.week, week), eq(platformWeeklyNews.status, "prete")))
    .limit(1)
  return row ? toWeeklyNews(row) : null
}

export async function listWeeklyNews(limit = 12): Promise<WeeklyNewsRecord[]> {
  const rows = await db.select().from(platformWeeklyNews).orderBy(desc(platformWeeklyNews.week), desc(platformWeeklyNews.id)).limit(limit)
  return rows.map(toWeeklyNews)
}

export async function markWeeklyNewsSent(id: number): Promise<void> {
  await db
    .update(platformWeeklyNews)
    .set({ status: "envoyee", updatedAt: new Date() })
    .where(and(eq(platformWeeklyNews.id, id), eq(platformWeeklyNews.status, "prete")))
}

/** « Retirer cette semaine » : seule une actu encore « prete » peut être retirée. */
export async function retireWeeklyNews(id: number): Promise<boolean> {
  const rows = await db
    .update(platformWeeklyNews)
    .set({ status: "retiree", updatedAt: new Date() })
    .where(and(eq(platformWeeklyNews.id, id), eq(platformWeeklyNews.status, "prete")))
    .returning({ id: platformWeeklyNews.id })
  return rows.length > 0
}

export type SaveWeeklyNewsResult =
  | { kind: "created" | "replaced"; id: number }
  | { kind: "sent" }
  | { kind: "retired" }
  | { kind: "ticket_gone" }

/** Le ticket du mardi (ou d'après) de cette semaine est-il déjà créé ? Un premier envoi le lundi ne compte pas. */
export async function weekTicketGone(week: string): Promise<boolean> {
  try {
    const rows = await db
      .select({ sendDate: newsletterCampaigns.sendDate })
      .from(newsletterCampaigns)
      .where(eq(newsletterCampaigns.kind, "nouveautes"))
      .orderBy(desc(newsletterCampaigns.sendDate))
      .limit(4)
    return rows.some((r) => isoWeekKey(r.sendDate) === week && new Date(`${r.sendDate}T12:00:00Z`).getUTCDay() !== 1)
  } catch {
    return false // table des campagnes absente : aucun ticket n'a pu partir
  }
}

/**
 * Idempotent par semaine : remplace l'actu « prete » de la semaine. Semaine déjà envoyée : refus. Semaine retirée :
 * l'API refuse (une relance de l'outil ne doit pas annuler un retrait), le super-admin peut en poser une autre.
 */
export async function saveWeeklyNews(input: WeeklyNewsInput, origin: "api" | "admin"): Promise<SaveWeeklyNewsResult> {
  const values = {
    title: input.title,
    summary: input.summary,
    sourceName: input.sourceName,
    sourceUrl: input.sourceUrl,
    toolName: input.tool?.name ?? null,
    toolText: input.tool?.text ?? null,
    toolUrl: input.tool?.url ?? null,
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const rows = await db.select().from(platformWeeklyNews).where(eq(platformWeeklyNews.week, input.week))
    if (rows.some((r) => r.status === "envoyee")) return { kind: "sent" }
    if (await weekTicketGone(input.week)) return { kind: "ticket_gone" }
    const ready = rows.find((r) => r.status === "prete")
    if (ready) {
      const updated = await db
        .update(platformWeeklyNews)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(platformWeeklyNews.id, ready.id), eq(platformWeeklyNews.status, "prete")))
        .returning({ id: platformWeeklyNews.id })
      if (updated[0]) return { kind: "replaced", id: updated[0].id }
      continue
    }
    if (origin === "api" && rows.some((r) => r.status === "retiree")) return { kind: "retired" }
    const inserted = await db
      .insert(platformWeeklyNews)
      .values({ week: input.week, ...values, status: "prete" })
      .onConflictDoNothing()
      .returning({ id: platformWeeklyNews.id })
    if (inserted[0]) return { kind: "created", id: inserted[0].id }
  }
  return { kind: "sent" }
}
