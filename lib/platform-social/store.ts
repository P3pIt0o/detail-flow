import "server-only"
import { and, asc, desc, eq, gt, isNull, lte, ne, or } from "drizzle-orm"
import { db } from "@/lib/db"
import { platformSocialAccounts as accounts, platformSocialPosts as posts } from "@/lib/db/schema"
import { STUCK_AFTER_MS } from "@/lib/flow/social/config"
import type { SaveAccountInput } from "@/lib/flow/social/oauth"
import { isMissingTable } from "@/lib/flow/social/store"
import type { FailureCode, NewPost, PlatformSlot, PostKind, QueuedPlatformPost } from "./model"

/**
 * L182 — accès base du planificateur de la PLATEFORME. Tables sans `companyId` : réservées aux appelants
 * qui ont vérifié super-admin, secret d'API ou secret du cron. Table absente : lectures vides.
 */

async function orEmpty<T>(run: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (isMissingTable(e)) return empty
    throw e
  }
}

export type AccountRow = {
  id: number
  slot: PlatformSlot
  providerUserId: string
  username: string
  tokenCiphertext: string
  expiresAt: Date | null
  lastRefreshAt: Date | null
}

export async function listAccounts(): Promise<{ available: boolean; accounts: AccountRow[] }> {
  return orEmpty<{ available: boolean; accounts: AccountRow[] }>(
    async () => ({ available: true, accounts: (await db.select().from(accounts)) as AccountRow[] }),
    { available: false, accounts: [] },
  )
}

export async function getAccount(slot: PlatformSlot): Promise<AccountRow | null> {
  return orEmpty(async () => {
    const [row] = await db.select().from(accounts).where(eq(accounts.slot, slot)).limit(1)
    return (row as AccountRow | undefined) ?? null
  }, null)
}

export async function saveAccount(slot: PlatformSlot, input: Omit<SaveAccountInput, "companyId">): Promise<void> {
  const values = {
    providerUserId: input.providerUserId,
    username: input.username,
    tokenCiphertext: input.tokenCiphertext,
    expiresAt: input.expiresAt,
    lastRefreshAt: input.now,
    connectedByUserId: input.connectedByUserId,
    updatedAt: input.now,
  }
  await db
    .insert(accounts)
    .values({ slot, createdAt: input.now, ...values })
    .onConflictDoUpdate({ target: accounts.slot, set: values })
}

export async function saveAccountToken(accountId: number, cipher: string, expiresAt: Date, now: Date): Promise<void> {
  await db
    .update(accounts)
    .set({ tokenCiphertext: cipher, expiresAt, lastRefreshAt: now, updatedAt: now })
    .where(eq(accounts.id, accountId))
}

/** Déconnexion : jeton supprimé, publications à venir de CE compte annulées. */
export async function deleteAccount(slot: PlatformSlot): Promise<void> {
  await db
    .update(posts)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(posts.slot, slot), eq(posts.status, "scheduled")))
  await db.delete(accounts).where(eq(accounts.slot, slot))
}

export async function findAccountsExpiringBefore(now: Date, before: Date): Promise<AccountRow[]> {
  return orEmpty(
    async () =>
      (await db.select().from(accounts).where(and(gt(accounts.expiresAt, now), lte(accounts.expiresAt, before)))) as AccountRow[],
    [],
  )
}

export type PostRow = {
  id: number
  slot: PlatformSlot
  kind: PostKind
  status: string
  caption: string
  scheduledAt: Date
  permalink: string | null
  lastErrorCode: string | null
}

const listFields = {
  id: posts.id,
  slot: posts.slot,
  kind: posts.kind,
  status: posts.status,
  caption: posts.caption,
  scheduledAt: posts.scheduledAt,
  permalink: posts.permalink,
  lastErrorCode: posts.lastErrorCode,
}

// shortcut: les 300 plus récentes suffisent à l'écran ; paginer si l'historique dépasse quelques mois.
export async function listPosts(limit = 300): Promise<PostRow[]> {
  return orEmpty(
    async () => (await db.select(listFields).from(posts).orderBy(desc(posts.scheduledAt)).limit(limit)) as PostRow[],
    [],
  )
}

export async function findByKey(key: string): Promise<{ id: number; status: string; scheduledAt: Date } | null> {
  const [row] = await db
    .select({ id: posts.id, status: posts.status, scheduledAt: posts.scheduledAt })
    .from(posts)
    .where(eq(posts.idempotencyKey, key))
    .limit(1)
  return row ?? null
}

/** null : la clé existe déjà (appel simultané) — rien n'est ajouté. */
export async function insertPost(input: NewPost & { createdByUserId: string }): Promise<number | null> {
  const [row] = await db.insert(posts).values(input).onConflictDoNothing({ target: posts.idempotencyKey }).returning({ id: posts.id })
  return row?.id ?? null
}

/** Réservation atomique scheduled → publishing : un seul envoi possible. */
export async function claimPost(postId: number, now: Date): Promise<boolean> {
  const rows = await db
    .update(posts)
    .set({ status: "publishing", lockedAt: now, updatedAt: now })
    .where(and(eq(posts.id, postId), eq(posts.status, "scheduled")))
    .returning({ id: posts.id })
  return rows.length > 0
}

export async function saveContainer(postId: number, containerId: string | null): Promise<void> {
  await db.update(posts).set({ containerId, updatedAt: new Date() }).where(eq(posts.id, postId))
}

export async function markPublished(postId: number, mediaId: string, now: Date): Promise<void> {
  await db
    .update(posts)
    .set({ status: "published", providerMediaId: mediaId, publishedAt: now, lastErrorCode: null, lockedAt: null, updatedAt: now })
    .where(eq(posts.id, postId))
}

export async function savePermalink(postId: number, permalink: string): Promise<void> {
  await db.update(posts).set({ permalink }).where(eq(posts.id, postId))
}

export async function markRetry(postId: number, attempts: number, nextAttemptAt: Date, code: string): Promise<void> {
  await db
    .update(posts)
    .set({ status: "scheduled", attempts, nextAttemptAt, lastErrorCode: code.slice(0, 40), lockedAt: null, updatedAt: new Date() })
    .where(eq(posts.id, postId))
}

export async function markFailed(postId: number, attempts: number, code: FailureCode): Promise<void> {
  await db
    .update(posts)
    .set({ status: "failed", attempts, lastErrorCode: code, lockedAt: null, updatedAt: new Date() })
    .where(eq(posts.id, postId))
}

export async function cancelPost(postId: number): Promise<boolean> {
  const rows = await db
    .update(posts)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(posts.id, postId), eq(posts.status, "scheduled")))
    .returning({ id: posts.id })
  return rows.length > 0
}

/** « Réessayer » : jamais pour une issue inconnue. Le conteneur est gardé : son statut sera relu. */
export async function retryPost(postId: number, now: Date): Promise<boolean> {
  const rows = await db
    .update(posts)
    .set({ status: "scheduled", attempts: 0, scheduledAt: now, nextAttemptAt: null, lastErrorCode: null, updatedAt: now })
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.status, "failed"),
        or(isNull(posts.lastErrorCode), ne(posts.lastErrorCode, "check_instagram")),
      ),
    )
    .returning({ id: posts.id })
  return rows.length > 0
}

export async function findDuePosts(now: Date, limit: number): Promise<QueuedPlatformPost[]> {
  return orEmpty(async () => {
    const rows = await db
      .select({
        id: posts.id,
        slot: posts.slot,
        kind: posts.kind,
        caption: posts.caption,
        mediaPaths: posts.mediaPaths,
        taggedUsername: posts.taggedUsername,
        attempts: posts.attempts,
        containerId: posts.containerId,
      })
      .from(posts)
      .where(
        and(
          eq(posts.status, "scheduled"),
          lte(posts.scheduledAt, now),
          or(isNull(posts.nextAttemptAt), lte(posts.nextAttemptAt, now)),
        ),
      )
      .orderBy(asc(posts.scheduledAt))
      .limit(limit)
    return rows as QueuedPlatformPost[]
  }, [])
}

/** Publications « en cours » depuis plus de 15 min → « Vérifiez sur Instagram » ; rend celles modifiées. */
export async function failStuckPosts(now: Date): Promise<Array<Pick<QueuedPlatformPost, "id" | "slot" | "kind">>> {
  return orEmpty(async () => {
    const rows = await db
      .update(posts)
      .set({ status: "failed", lastErrorCode: "check_instagram", lockedAt: null, updatedAt: now })
      .where(and(eq(posts.status, "publishing"), lte(posts.lockedAt, new Date(now.getTime() - STUCK_AFTER_MS))))
      .returning({ id: posts.id, slot: posts.slot, kind: posts.kind })
    return rows as Array<Pick<QueuedPlatformPost, "id" | "slot" | "kind">>
  }, [])
}
