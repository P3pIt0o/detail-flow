import { MAX_ATTEMPTS, RETRY_DELAY_MS } from "@/lib/flow/social/config"
import { isVideoPath } from "@/lib/flow/social/media-path"
import { ProviderError, type ProviderClient } from "@/lib/flow/social/meta-client"
import type { PublishOutcome } from "@/lib/flow/social/publisher"
import type { FailureCode, PlatformSlot, QueuedPlatformPost } from "./model"

/**
 * L182 — publication d'un élément de la file plateforme (dépendances injectées), mêmes règles d'erreur
 * que L127. Anti-doublon : réservation atomique ; `containerId` enregistré AVANT toute publication et son
 * statut relu à la reprise ; issue inconnue → « Vérifiez sur Instagram », jamais renvoyée.
 */

export type PlatformAccount = { providerUserId: string; tokenCiphertext: string; expiresAt: Date | null }

export type PlatformPublisherDeps = {
  client: ProviderClient
  claim(postId: number, now: Date): Promise<boolean>
  getAccount(slot: PlatformSlot): Promise<PlatformAccount | null>
  saveContainer(postId: number, containerId: string | null): Promise<void>
  markPublished(postId: number, mediaId: string, now: Date): Promise<void>
  savePermalink(postId: number, permalink: string): Promise<void>
  markRetry(postId: number, attempts: number, nextAttemptAt: Date, code: string): Promise<void>
  markFailed(postId: number, attempts: number, code: FailureCode): Promise<void>
  notifyFailure(post: Pick<QueuedPlatformPost, "id" | "slot" | "kind">, code: FailureCode): Promise<void>
  decrypt(cipher: string): string | null
  mediaUrl(pathname: string, now: Date): string
  now(): Date
  sleep(ms: number): Promise<void>
  /** Heure limite (ms) pour COMMENCER un appel à Meta ; passée, l'essai est reporté. */
  deadline?: number
}

/** Essais tant que le média n'est pas prêt chez Meta (vidéo), avant « délai dépassé ». */
export const MAX_READY_ATTEMPTS = 6
const IMAGE_CHECKS = { count: 5, waitMs: 2000 }
const VIDEO_CHECKS = { count: 20, waitMs: 5000 }
/** Le passage suivant tombe 30 min après : la marge évite de le manquer de quelques secondes. */
const NEXT_RUN_MS = RETRY_DELAY_MS - 60_000

export async function publishPlatformPost(post: QueuedPlatformPost, deps: PlatformPublisherDeps): Promise<PublishOutcome> {
  const now = deps.now()
  if (!(await deps.claim(post.id, now))) return "skipped"
  const attempts = post.attempts + 1

  const fail = async (code: FailureCode): Promise<PublishOutcome> => {
    await deps.markFailed(post.id, attempts, code)
    await deps.notifyFailure(post, code)
    return "failed"
  }

  const account = await deps.getAccount(post.slot)
  if (!account) return fail("not_connected")
  const token = deps.decrypt(account.tokenCiphertext)
  if (!token || (account.expiresAt && account.expiresAt.getTime() <= now.getTime())) return fail("reconnect")
  const user = account.providerUserId

  const checkBudget = () => {
    if (deps.deadline !== undefined && deps.now().getTime() >= deps.deadline) {
      throw new ProviderError("transient", "time_budget")
    }
  }
  const waitReady = async (containerId: string, checks: typeof IMAGE_CHECKS) => {
    for (let i = 0; i < checks.count; i++) {
      checkBudget()
      const s = await deps.client.containerStatus(token, containerId)
      if (s === "FINISHED") return
      if (s === "ERROR" || s === "EXPIRED") throw new ProviderError("rejected", `container_${s.toLowerCase()}`)
      if (s === "PUBLISHED") throw new ProviderError("unknown_outcome", "already_published")
      await deps.sleep(checks.waitMs)
    }
    throw new ProviderError("transient", "not_ready")
  }

  const media = (path: string): Record<string, string> =>
    isVideoPath(path) ? { video_url: deps.mediaUrl(path, now) } : { image_url: deps.mediaUrl(path, now) }
  // Une identification au plus ; Meta demande une position sur les images, pas sur les reels.
  const tags = (position: boolean): Record<string, string> =>
    post.taggedUsername
      ? { user_tags: JSON.stringify([{ username: post.taggedUsername, ...(position ? { x: 0.5, y: 0.5 } : {}) }]) }
      : {}

  const createContainer = async (): Promise<string> => {
    const [first] = post.mediaPaths
    checkBudget()
    if (post.kind === "carousel") {
      const children: string[] = []
      for (const [i, path] of post.mediaPaths.entries()) {
        checkBudget()
        const child = await deps.client.createMedia(token, user, { ...media(path), is_carousel_item: "true", ...(i === 0 ? tags(true) : {}) })
        await waitReady(child, IMAGE_CHECKS)
        children.push(child)
      }
      checkBudget()
      return deps.client.createCarousel(token, user, { children, caption: post.caption })
    }
    const caption: Record<string, string> = post.caption ? { caption: post.caption } : {}
    if (post.kind === "story") return deps.client.createMedia(token, user, { media_type: "STORIES", ...media(first), ...tags(true) })
    if (post.kind === "reel") {
      return deps.client.createMedia(token, user, { media_type: "REELS", share_to_feed: "true", ...media(first), ...caption, ...tags(false) })
    }
    return deps.client.createMedia(token, user, { ...media(first), ...caption, ...tags(true) })
  }

  let mediaId: string
  try {
    let containerId = post.containerId
    // Reprise : statut relu AVANT tout. Expiré (jamais publié) → recréé ; déjà publié → jamais renvoyé.
    if (containerId) {
      const previous = await deps.client.containerStatus(token, containerId)
      if (previous === "PUBLISHED") throw new ProviderError("unknown_outcome", "already_published")
      if (previous === "EXPIRED") containerId = null
    }
    if (!containerId) {
      containerId = await createContainer()
      await deps.saveContainer(post.id, containerId)
    }
    await waitReady(containerId, post.mediaPaths.some(isVideoPath) ? VIDEO_CHECKS : IMAGE_CHECKS)
    checkBudget() // dernier point sûr avant la publication
    mediaId = await deps.client.publish(token, user, containerId)
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError("transient", "unexpected")
    if (err.kind === "auth") return fail("reconnect")
    if (err.kind === "unknown_outcome") return fail("check_instagram")
    if (err.kind === "rejected") {
      await deps.saveContainer(post.id, null)
      return fail("rejected")
    }
    const slow = err.code === "not_ready" || err.code === "time_budget"
    if (attempts < (slow ? MAX_READY_ATTEMPTS : MAX_ATTEMPTS)) {
      await deps.markRetry(post.id, attempts, new Date(now.getTime() + NEXT_RUN_MS), err.code)
      return "retry"
    }
    return fail(slow ? "timeout" : "unavailable")
  }

  // Hors du try : publiée chez Meta. Si l'écriture échoue, la ligne reste « en cours » puis
  // « Vérifiez sur Instagram » — jamais un nouvel envoi.
  await deps.markPublished(post.id, mediaId, deps.now())
  try {
    const link = await deps.client.permalink(token, mediaId)
    if (link) await deps.savePermalink(post.id, link)
  } catch {
    // Le lien est un confort : son absence ne change pas le statut.
  }
  return "published"
}
