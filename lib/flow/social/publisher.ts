import {
  MAX_ATTEMPTS,
  MIN_TOKEN_AGE_FOR_REFRESH_MS,
  REFRESH_BEFORE_MS,
  RETRY_DELAY_MS,
} from "./config"
import { ProviderError, type ProviderClient } from "./meta-client"

/**
 * L127 — publication d'un élément de la file, sans accès direct à la base (dépendances injectées).
 *
 * Anti-doublon : la publication est d'abord « réservée » (scheduled → publishing, atomique) ;
 * si la réservation échoue, rien n'est envoyé. Une issue inconnue après l'appel de publication
 * passe en échec « Vérifiez sur Instagram » et n'est jamais renvoyée seule.
 */

export type QueuedPost = {
  id: number
  companyId: number
  caption: string
  mediaPaths: string[]
  attempts: number
}

export type ConnectedAccount = {
  id: number
  companyId: number
  providerUserId: string
  tokenCiphertext: string
  expiresAt: Date | null
  lastRefreshAt: Date | null
}

/** Codes d'échec affichés au pro (messages dans `failureMessage`). */
export type FailureCode = "not_connected" | "reconnect" | "rejected" | "unavailable" | "check_instagram"

export type PublisherDeps = {
  client: ProviderClient
  claim(companyId: number, postId: number, now: Date): Promise<boolean>
  getAccount(companyId: number): Promise<ConnectedAccount | null>
  markPublished(companyId: number, postId: number, mediaId: string, now: Date): Promise<void>
  markRetry(companyId: number, postId: number, attempts: number, nextAttemptAt: Date, code: string): Promise<void>
  markFailed(companyId: number, postId: number, attempts: number, code: FailureCode): Promise<void>
  decrypt(cipher: string): string | null
  mediaUrl(pathname: string, now: Date): string
  now(): Date
  sleep(ms: number): Promise<void>
  /**
   * Heure limite (ms) pour COMMENCER un appel au réseau social. Passée, rien n'est encore publié :
   * l'essai est reporté (nouvel essai dans 30 min) au lieu d'être coupé par la plateforme en plein
   * envoi (ligne bloquée « en cours », risque de doublon). Absent : pas de limite.
   */
  deadline?: number
}

export type PublishOutcome = "published" | "retry" | "failed" | "skipped"

const READY_CHECKS = 5
const READY_WAIT_MS = 2000

/** Durée max d'une publication « tout de suite » avant report (l'appel final peut encore durer 20 s). */
export const PUBLISH_BUDGET_MS = 30_000

function checkBudget(deps: PublisherDeps): void {
  if (deps.deadline !== undefined && deps.now().getTime() >= deps.deadline) {
    throw new ProviderError("transient", "time_budget")
  }
}

async function waitReady(deps: PublisherDeps, token: string, containerId: string): Promise<void> {
  for (let i = 0; i < READY_CHECKS; i++) {
    checkBudget(deps)
    const s = await deps.client.containerStatus(token, containerId)
    if (s === "FINISHED") return
    if (s === "ERROR" || s === "EXPIRED") throw new ProviderError("rejected", `container_${s.toLowerCase()}`)
    if (s === "PUBLISHED") throw new ProviderError("unknown_outcome", "already_published")
    await deps.sleep(READY_WAIT_MS)
  }
  throw new ProviderError("transient", "not_ready")
}

export async function publishPost(post: QueuedPost, deps: PublisherDeps): Promise<PublishOutcome> {
  const now = deps.now()
  if (!(await deps.claim(post.companyId, post.id, now))) return "skipped"
  const attempts = post.attempts + 1

  const account = await deps.getAccount(post.companyId)
  if (!account || account.companyId !== post.companyId) {
    await deps.markFailed(post.companyId, post.id, attempts, "not_connected")
    return "failed"
  }
  const token = deps.decrypt(account.tokenCiphertext)
  if (!token || (account.expiresAt && account.expiresAt.getTime() <= now.getTime())) {
    await deps.markFailed(post.companyId, post.id, attempts, "reconnect")
    return "failed"
  }
  const paths = post.mediaPaths.slice(0, 2)
  if (paths.length === 0) {
    await deps.markFailed(post.companyId, post.id, attempts, "rejected")
    return "failed"
  }

  try {
    let containerId: string
    checkBudget(deps)
    if (paths.length === 1) {
      containerId = await deps.client.createImage(token, account.providerUserId, {
        imageUrl: deps.mediaUrl(paths[0], now),
        caption: post.caption,
      })
    } else {
      const children: string[] = []
      for (const p of paths) {
        checkBudget(deps)
        const child = await deps.client.createImage(token, account.providerUserId, {
          imageUrl: deps.mediaUrl(p, now),
          carouselItem: true,
        })
        await waitReady(deps, token, child)
        children.push(child)
      }
      checkBudget(deps)
      containerId = await deps.client.createCarousel(token, account.providerUserId, { children, caption: post.caption })
    }
    await waitReady(deps, token, containerId)
    checkBudget(deps) // dernier point sûr : après l'appel de publication, l'issue n'est plus reportable
    const mediaId = await deps.client.publish(token, account.providerUserId, containerId)
    await deps.markPublished(post.companyId, post.id, mediaId, deps.now())
    return "published"
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError("transient", "unexpected")
    if (err.kind === "auth") {
      await deps.markFailed(post.companyId, post.id, attempts, "reconnect")
      return "failed"
    }
    if (err.kind === "rejected") {
      await deps.markFailed(post.companyId, post.id, attempts, "rejected")
      return "failed"
    }
    if (err.kind === "unknown_outcome") {
      await deps.markFailed(post.companyId, post.id, attempts, "check_instagram")
      return "failed"
    }
    if (attempts < MAX_ATTEMPTS) {
      await deps.markRetry(post.companyId, post.id, attempts, new Date(now.getTime() + RETRY_DELAY_MS), err.code)
      return "retry"
    }
    await deps.markFailed(post.companyId, post.id, attempts, "unavailable")
    return "failed"
  }
}

/** Faut-il renouveler le jeton (expire dans < 7 j et obtenu il y a > 24 h) ? */
export function needsRefresh(
  account: Pick<ConnectedAccount, "expiresAt" | "lastRefreshAt">,
  now: Date,
): boolean {
  if (!account.expiresAt) return false
  const left = account.expiresAt.getTime() - now.getTime()
  if (left <= 0 || left > REFRESH_BEFORE_MS) return false
  if (account.lastRefreshAt && now.getTime() - account.lastRefreshAt.getTime() < MIN_TOKEN_AGE_FOR_REFRESH_MS) return false
  return true
}

export type RefreshDeps = {
  client: ProviderClient
  decrypt(cipher: string): string | null
  encrypt(plain: string): string
  saveToken(companyId: number, accountId: number, cipher: string, expiresAt: Date, now: Date): Promise<void>
}

/** Renouvelle le jeton ; "skipped" si inutile, "failed" sans rien modifier en cas d'erreur. */
export async function refreshAccountToken(
  account: ConnectedAccount,
  now: Date,
  deps: RefreshDeps,
): Promise<"refreshed" | "skipped" | "failed"> {
  if (!needsRefresh(account, now)) return "skipped"
  const token = deps.decrypt(account.tokenCiphertext)
  if (!token) return "failed"
  try {
    const r = await deps.client.refresh(token)
    const expiresAt = new Date(now.getTime() + (r.expiresIn > 0 ? r.expiresIn : 60 * 24 * 3600) * 1000)
    await deps.saveToken(account.companyId, account.id, deps.encrypt(r.accessToken), expiresAt, now)
    return "refreshed"
  } catch {
    return "failed"
  }
}
