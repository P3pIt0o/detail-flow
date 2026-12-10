import "server-only"
import { and, asc, desc, eq, gt, isNull, lte, ne, notInArray, or } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings, flowSocialPosts, socialAccounts } from "@/lib/db/schema"
import { SOCIAL_PROVIDER, STUCK_AFTER_MS, type SocialFormat } from "./config"
import { UNKNOWN_OUTCOME_CODE, type PostStatus } from "./messages"
import type { ConnectedAccount, FailureCode, QueuedPost } from "./publisher"
import type { SaveAccountInput } from "./oauth"

/**
 * L127 — accès base de Flow (publication). Toute lecture/écriture d'une entreprise filtre
 * par `companyId` (fourni par la garde serveur). Seules les fonctions du cron (`findDue…`,
 * `findStuck…`, `findAccountsExpiringBefore`) parcourent toutes les entreprises, puis
 * chaque écriture qui suit refiltre par `companyId`.
 * Table absente (migration non appliquée) : lectures vides, aucun plantage.
 */

export function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return (e?.code ?? e?.cause?.code) === "42P01"
}

async function orEmpty<T>(run: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (isMissingTable(e)) return empty
    throw e
  }
}

export type AccountSummary = ConnectedAccount & { username: string; autoPublish: boolean }

const accountFields = {
  id: socialAccounts.id,
  companyId: socialAccounts.companyId,
  providerUserId: socialAccounts.providerUserId,
  username: socialAccounts.username,
  tokenCiphertext: socialAccounts.tokenCiphertext,
  expiresAt: socialAccounts.expiresAt,
  lastRefreshAt: socialAccounts.lastRefreshAt,
  autoPublish: socialAccounts.autoPublish,
}

export async function getAccount(companyId: number): Promise<AccountSummary | null> {
  return orEmpty(async () => {
    const [row] = await db
      .select(accountFields)
      .from(socialAccounts)
      .where(and(eq(socialAccounts.companyId, companyId), eq(socialAccounts.provider, SOCIAL_PROVIDER)))
      .limit(1)
    return (row as AccountSummary | undefined) ?? null
  }, null)
}

export async function saveAccount(input: SaveAccountInput): Promise<void> {
  await db
    .insert(socialAccounts)
    .values({
      companyId: input.companyId,
      provider: SOCIAL_PROVIDER,
      providerUserId: input.providerUserId,
      username: input.username,
      tokenCiphertext: input.tokenCiphertext,
      expiresAt: input.expiresAt,
      lastRefreshAt: input.now,
      connectedByUserId: input.connectedByUserId,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: [socialAccounts.companyId, socialAccounts.provider],
      set: {
        providerUserId: input.providerUserId,
        username: input.username,
        tokenCiphertext: input.tokenCiphertext,
        expiresAt: input.expiresAt,
        lastRefreshAt: input.now,
        connectedByUserId: input.connectedByUserId,
        updatedAt: input.now,
      },
    })
}

export async function saveAccountToken(
  companyId: number,
  accountId: number,
  cipher: string,
  expiresAt: Date,
  now: Date,
): Promise<void> {
  await db
    .update(socialAccounts)
    .set({ tokenCiphertext: cipher, expiresAt, lastRefreshAt: now, updatedAt: now })
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.companyId, companyId)))
}

export async function setAutoPublish(companyId: number, value: boolean): Promise<boolean> {
  const rows = await db
    .update(socialAccounts)
    .set({ autoPublish: value, updatedAt: new Date() })
    .where(and(eq(socialAccounts.companyId, companyId), eq(socialAccounts.provider, SOCIAL_PROVIDER)))
    .returning({ id: socialAccounts.id })
  return rows.length > 0
}

/**
 * L156 — Instagram quitte « Tout seul » : les publications créées PAR FLOW et pas encore parues sont annulées
 * (celles programmées par le pro restent). Table absente : rien à annuler.
 */
export async function cancelFlowPosts(companyId: number): Promise<void> {
  try {
    await db
      .update(flowSocialPosts)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(eq(flowSocialPosts.companyId, companyId), eq(flowSocialPosts.createdByUserId, "flow"), eq(flowSocialPosts.status, "scheduled")))
  } catch (err) {
    if (!isMissingTable(err)) throw err
  }
}

/** Déconnexion : jeton supprimé, publications programmées annulées (de CETTE entreprise seulement). */
export async function disconnectAccount(companyId: number): Promise<void> {
  const now = new Date()
  await db
    .update(flowSocialPosts)
    .set({ status: "cancelled", updatedAt: now })
    .where(and(eq(flowSocialPosts.companyId, companyId), eq(flowSocialPosts.status, "scheduled")))
  await db
    .delete(socialAccounts)
    .where(and(eq(socialAccounts.companyId, companyId), eq(socialAccounts.provider, SOCIAL_PROVIDER)))
}

export type PostRow = {
  id: number
  companyId: number
  status: PostStatus
  caption: string
  format: string
  mediaPaths: string[]
  scheduledAt: Date
  attempts: number
  publishedAt: Date | null
  lastErrorCode: string | null
}

const postFields = {
  id: flowSocialPosts.id,
  companyId: flowSocialPosts.companyId,
  status: flowSocialPosts.status,
  caption: flowSocialPosts.caption,
  format: flowSocialPosts.format,
  mediaPaths: flowSocialPosts.mediaPaths,
  scheduledAt: flowSocialPosts.scheduledAt,
  attempts: flowSocialPosts.attempts,
  publishedAt: flowSocialPosts.publishedAt,
  lastErrorCode: flowSocialPosts.lastErrorCode,
}

export async function listPosts(companyId: number, limit = 10): Promise<PostRow[]> {
  return orEmpty(async () => {
    const rows = await db
      .select(postFields)
      .from(flowSocialPosts)
      .where(eq(flowSocialPosts.companyId, companyId))
      .orderBy(desc(flowSocialPosts.createdAt))
      .limit(limit)
    return rows as PostRow[]
  }, [])
}

export async function getPost(companyId: number, postId: number): Promise<PostRow | null> {
  return orEmpty(async () => {
    const [row] = await db
      .select(postFields)
      .from(flowSocialPosts)
      .where(and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId)))
      .limit(1)
    return (row as PostRow | undefined) ?? null
  }, null)
}

/**
 * Anti-doublon à la création : publication « programmée » ou « en cours » de CETTE entreprise
 * avec exactement les mêmes photos (double appui, nouvel essai réseau, deux onglets) → son id.
 */
export async function findActivePostWithMedia(companyId: number, mediaPaths: string[]): Promise<number | null> {
  const rows = await db
    .select({ id: flowSocialPosts.id, mediaPaths: flowSocialPosts.mediaPaths })
    .from(flowSocialPosts)
    .where(
      and(
        eq(flowSocialPosts.companyId, companyId),
        or(eq(flowSocialPosts.status, "scheduled"), eq(flowSocialPosts.status, "publishing")),
      ),
    )
    .limit(50)
  const key = JSON.stringify(mediaPaths)
  return rows.find((r) => JSON.stringify(r.mediaPaths) === key)?.id ?? null
}

export async function insertPost(input: {
  companyId: number
  bookingId: number | null
  caption: string
  format: SocialFormat
  mediaPaths: string[]
  scheduledAt: Date
  createdByUserId: string
  now: Date
}): Promise<number> {
  const [row] = await db
    .insert(flowSocialPosts)
    .values({
      companyId: input.companyId,
      provider: SOCIAL_PROVIDER,
      bookingId: input.bookingId,
      status: "scheduled",
      caption: input.caption,
      format: input.format,
      mediaPaths: input.mediaPaths,
      scheduledAt: input.scheduledAt,
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .returning({ id: flowSocialPosts.id })
  return row.id
}

/** Réservation atomique scheduled → publishing : un seul envoi possible. */
export async function claimPost(companyId: number, postId: number, now: Date): Promise<boolean> {
  const rows = await db
    .update(flowSocialPosts)
    .set({ status: "publishing", lockedAt: now, updatedAt: now })
    .where(
      and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId), eq(flowSocialPosts.status, "scheduled")),
    )
    .returning({ id: flowSocialPosts.id })
  return rows.length > 0
}

export async function markPublished(companyId: number, postId: number, mediaId: string, now: Date): Promise<void> {
  await db
    .update(flowSocialPosts)
    .set({ status: "published", providerMediaId: mediaId, publishedAt: now, lastErrorCode: null, lockedAt: null, updatedAt: now })
    .where(and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId)))
}

export async function markRetry(
  companyId: number,
  postId: number,
  attempts: number,
  nextAttemptAt: Date,
  code: string,
): Promise<void> {
  await db
    .update(flowSocialPosts)
    .set({ status: "scheduled", attempts, nextAttemptAt, lastErrorCode: code.slice(0, 40), lockedAt: null, updatedAt: new Date() })
    .where(and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId)))
}

export async function markFailed(companyId: number, postId: number, attempts: number, code: FailureCode): Promise<void> {
  await db
    .update(flowSocialPosts)
    .set({ status: "failed", attempts, lastErrorCode: code, lockedAt: null, updatedAt: new Date() })
    .where(and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId)))
}

/** Annule une publication programmée de CETTE entreprise. */
export async function cancelPost(companyId: number, postId: number): Promise<boolean> {
  const rows = await db
    .update(flowSocialPosts)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(eq(flowSocialPosts.id, postId), eq(flowSocialPosts.companyId, companyId), eq(flowSocialPosts.status, "scheduled")),
    )
    .returning({ id: flowSocialPosts.id })
  return rows.length > 0
}

/**
 * « Réessayer » : une publication en échec de CETTE entreprise repart maintenant.
 * Jamais pour une issue inconnue (`check_instagram`, peut-être déjà en ligne) : anti-doublon.
 */
export async function retryPost(companyId: number, postId: number, now: Date): Promise<boolean> {
  const rows = await db
    .update(flowSocialPosts)
    .set({ status: "scheduled", attempts: 0, scheduledAt: now, nextAttemptAt: null, lastErrorCode: null, updatedAt: now })
    .where(
      and(
        eq(flowSocialPosts.id, postId),
        eq(flowSocialPosts.companyId, companyId),
        eq(flowSocialPosts.status, "failed"),
        or(isNull(flowSocialPosts.lastErrorCode), ne(flowSocialPosts.lastErrorCode, UNKNOWN_OUTCOME_CODE)),
      ),
    )
    .returning({ id: flowSocialPosts.id })
  return rows.length > 0
}

/** Cron : publications dues (toutes entreprises), chaque ligne garde son companyId. */
export async function findDuePosts(now: Date, limit = 10, excludedCompanyIds: number[] = []): Promise<QueuedPost[]> {
  return orEmpty(async () => {
    const rows = await db
      .select({
        id: flowSocialPosts.id,
        companyId: flowSocialPosts.companyId,
        caption: flowSocialPosts.caption,
        mediaPaths: flowSocialPosts.mediaPaths,
        attempts: flowSocialPosts.attempts,
      })
      .from(flowSocialPosts)
      .where(
        and(
          eq(flowSocialPosts.status, "scheduled"),
          lte(flowSocialPosts.scheduledAt, now),
          or(isNull(flowSocialPosts.nextAttemptAt), lte(flowSocialPosts.nextAttemptAt, now)),
          ...(excludedCompanyIds.length ? [notInArray(flowSocialPosts.companyId, excludedCompanyIds)] : []),
        ),
      )
      .orderBy(asc(flowSocialPosts.scheduledAt))
      .limit(limit)
    return rows as QueuedPost[]
  }, [])
}

/** Cron : publications « en cours » depuis plus de 15 min → échec « Vérifiez sur Instagram » (jamais renvoyées). */
export async function failStuckPosts(now: Date, limit = 50): Promise<number> {
  const stuck = await orEmpty(
    () =>
      db
        .select({ id: flowSocialPosts.id, companyId: flowSocialPosts.companyId, attempts: flowSocialPosts.attempts })
        .from(flowSocialPosts)
        .where(
          and(eq(flowSocialPosts.status, "publishing"), lte(flowSocialPosts.lockedAt, new Date(now.getTime() - STUCK_AFTER_MS))),
        )
        .limit(limit),
    [] as Array<{ id: number; companyId: number; attempts: number }>,
  )
  for (const p of stuck) {
    await db
      .update(flowSocialPosts)
      .set({ status: "failed", lastErrorCode: "check_instagram", lockedAt: null, updatedAt: now })
      .where(
        and(eq(flowSocialPosts.id, p.id), eq(flowSocialPosts.companyId, p.companyId), eq(flowSocialPosts.status, "publishing")),
      )
  }
  return stuck.length
}

/** Cron : comptes dont le jeton encore valide expire avant `before` (renouvellement). */
export async function findAccountsExpiringBefore(now: Date, before: Date, limit = 20): Promise<ConnectedAccount[]> {
  return orEmpty(async () => {
    const rows = await db
      .select(accountFields)
      .from(socialAccounts)
      .where(
        and(eq(socialAccounts.provider, SOCIAL_PROVIDER), gt(socialAccounts.expiresAt, now), lte(socialAccounts.expiresAt, before)),
      )
      .orderBy(asc(socialAccounts.expiresAt))
      .limit(limit)
    return rows as ConnectedAccount[]
  }, [])
}

/**
 * L134 — légendes des dernières publications de CETTE entreprise (tous statuts, la plus récente
 * d'abord) : rotation des titres sans nouvelle colonne.
 */
export async function recentPostCaptions(companyId: number, limit = 5): Promise<string[]> {
  return orEmpty(async () => {
    const rows = await db
      .select({ caption: flowSocialPosts.caption })
      .from(flowSocialPosts)
      .where(eq(flowSocialPosts.companyId, companyId))
      .orderBy(desc(flowSocialPosts.createdAt), desc(flowSocialPosts.id))
      .limit(limit)
    return rows.map((r) => r.caption ?? "")
  }, [])
}

export type VisitPostDetails = {
  id: number
  serviceName: string | null
  brand: string | null
  model: string | null
  durationMin: number | null
}

/** L134 — visite terminée de CETTE entreprise avec prestation, marque/modèle (1re prestation) et durée ; null sinon. */
export async function getVisitPostDetails(companyId: number, bookingId: number): Promise<VisitPostDetails | null> {
  if (!Number.isInteger(bookingId) || bookingId <= 0) return null
  const [b] = await db
    .select({ id: bookings.id, status: bookings.status, totalDurationMin: bookings.totalDurationMin })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  if (!b || b.status !== "completed") return null
  const items = await db
    .select({ serviceName: bookingItems.serviceName, brand: bookingItems.vehicleBrand, model: bookingItems.vehicleModel })
    .from(bookingItems)
    .where(eq(bookingItems.bookingId, b.id))
    .orderBy(asc(bookingItems.id))
    .limit(2)
  const item = items[0]
  return {
    id: b.id,
    serviceName: item?.serviceName ?? null,
    brand: item?.brand ?? null,
    model: item?.model ?? null,
    // Plusieurs prestations : la durée du rendez-vous n'est pas celle de la prestation publiée → non affichée.
    durationMin: items.length <= 1 && typeof b.totalDurationMin === "number" ? b.totalDurationMin : null,
  }
}

/** Visite terminée de CETTE entreprise (pour la légende) ; null sinon. */
export async function getCompletedVisit(
  companyId: number,
  bookingId: number,
): Promise<{ id: number; serviceName: string | null } | null> {
  if (!Number.isInteger(bookingId) || bookingId <= 0) return null
  const [b] = await db
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  if (!b || b.status !== "completed") return null
  const [item] = await db
    .select({ serviceName: bookingItems.serviceName })
    .from(bookingItems)
    .where(eq(bookingItems.bookingId, b.id))
    .orderBy(asc(bookingItems.id))
    .limit(1)
  return { id: b.id, serviceName: item?.serviceName ?? null }
}
