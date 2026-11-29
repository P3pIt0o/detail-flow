import "server-only"
import { getLoginMode, getMetaConfig, MAX_PHOTOS, REFRESH_BEFORE_MS, SOCIAL_FORMATS, type SocialFormat } from "./config"
import { decryptSecret, encryptSecret } from "./crypto"
import { buildCaption, normalizeCaption } from "./caption"
import { isCompanyMediaPath } from "./media-path"
import { createProviderClient, type FetchLike, type ProviderClient } from "./meta-client"
import { getFlowSocialPack } from "./pack"
import { publishPost, PUBLISH_BUDGET_MS, refreshAccountToken, type PublisherDeps } from "./publisher"
import { nextEveningSlot } from "./schedule"
import { signedMediaUrl } from "./signing"
import * as store from "./store"

/**
 * L127 — opérations de Flow (publication) appelées par les actions, routes et le cron.
 * `companyId` est TOUJOURS fourni par l'appelant depuis la garde serveur.
 */

export function getProviderClient(fetchImpl?: FetchLike): ProviderClient | null {
  const cfg = getMetaConfig()
  if (!cfg) return null
  return createProviderClient({ appId: cfg.appId, appSecret: cfg.appSecret, loginConfigId: cfg.loginConfigId, fetch: fetchImpl })
}

/** Cron (maxDuration 60 s) : aucun nouvel envoi commencé après 20 s, aucun appel commencé après 35 s. */
export const CRON_START_BUDGET_MS = 20_000
export const CRON_CALL_BUDGET_MS = 35_000
export const CRON_BATCH = 4

function publisherDeps(client: ProviderClient, siteUrl: string, deadline?: number): PublisherDeps {
  return {
    deadline,
    client,
    claim: store.claimPost,
    getAccount: store.getAccount,
    markPublished: store.markPublished,
    markRetry: store.markRetry,
    markFailed: store.markFailed,
    decrypt: (c) => decryptSecret(c),
    mediaUrl: (p, now) => signedMediaUrl(siteUrl, p, now),
    now: () => new Date(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  }
}

/** Légende proposée pour une entreprise (et sa visite éventuelle). */
export function suggestCaption(input: { serviceName?: string | null; city?: string | null }): string {
  return buildCaption(getFlowSocialPack(), input)
}

export type CreatePostInput = {
  mediaPaths: unknown
  format: unknown
  caption: unknown
  when: unknown
  bookingId: unknown
}

export type CreatePostResult =
  | { ok: true; postId: number; status: "scheduled" | "published" | "failed"; scheduledAt: string; errorCode?: string | null }
  | { ok: false; error: string }

/** Crée une publication (contrôles serveur : photos de l'entreprise, visite de l'entreprise, compte connecté). */
export async function createSocialPost(
  ctx: { companyId: number; userId: string; timezone: string | null; city: string | null },
  input: CreatePostInput,
  now = new Date(),
): Promise<CreatePostResult> {
  const cfg = getMetaConfig()
  if (!cfg) return { ok: false, error: "La publication Instagram arrive bientôt." }
  const account = await store.getAccount(ctx.companyId)
  if (!account) return { ok: false, error: "Connectez d'abord votre Instagram." }

  const paths = Array.isArray(input.mediaPaths) ? input.mediaPaths.filter((p): p is string => typeof p === "string") : []
  if (paths.length < 1 || paths.length > MAX_PHOTOS || new Set(paths).size !== paths.length) {
    return { ok: false, error: "Choisissez une ou deux photos." }
  }
  if (!paths.every((p) => isCompanyMediaPath(ctx.companyId, p))) return { ok: false, error: "Photo introuvable. Réessayez." }

  const format: SocialFormat = input.format === "square" ? "square" : "portrait"
  if (!(format in SOCIAL_FORMATS)) return { ok: false, error: "Format inconnu." }

  let bookingId: number | null = null
  let serviceName: string | null = null
  if (input.bookingId !== null && input.bookingId !== undefined && input.bookingId !== "") {
    const id = Number(input.bookingId)
    const visit = Number.isInteger(id) ? await store.getCompletedVisit(ctx.companyId, id) : null
    if (!visit) return { ok: false, error: "Rendez-vous introuvable." }
    bookingId = visit.id
    serviceName = visit.serviceName
  }

  const caption = normalizeCaption(input.caption) ?? suggestCaption({ serviceName, city: ctx.city })
  const publishNow = input.when === "now"
  const scheduledAt = publishNow ? now : nextEveningSlot(now, ctx.timezone)

  // Anti-doublon : mêmes photos déjà en attente ou en cours pour cette entreprise → aucune 2e publication.
  if ((await store.findActivePostWithMedia(ctx.companyId, paths)) !== null) {
    return { ok: false, error: "Ces photos sont déjà en cours de publication. Retrouvez-les dans le suivi." }
  }

  const postId = await store.insertPost({
    companyId: ctx.companyId,
    bookingId,
    caption,
    format,
    mediaPaths: paths,
    scheduledAt,
    createdByUserId: ctx.userId,
    now,
  })

  if (!publishNow) return { ok: true, postId, status: "scheduled", scheduledAt: scheduledAt.toISOString() }

  const client = getProviderClient()
  if (!client) return { ok: true, postId, status: "scheduled", scheduledAt: scheduledAt.toISOString() }
  // Durée bornée (report plutôt que coupure). La publication existe déjà : en cas d'erreur
  // inattendue, on rend son identifiant (suivi), jamais une invitation à la recréer.
  let outcome: Awaited<ReturnType<typeof publishPost>>
  try {
    outcome = await publishPost(
      { id: postId, companyId: ctx.companyId, caption, mediaPaths: paths, attempts: 0 },
      publisherDeps(client, cfg.siteUrl, Date.now() + PUBLISH_BUDGET_MS),
    )
  } catch (e) {
    console.error("[flow-social] publish_now_failed", { kind: e instanceof Error ? e.name : "unknown" })
    return { ok: true, postId, status: "failed", scheduledAt: scheduledAt.toISOString(), errorCode: "check_instagram" }
  }
  if (outcome === "published") return { ok: true, postId, status: "published", scheduledAt: scheduledAt.toISOString() }
  const row = await store.getPost(ctx.companyId, postId)
  return {
    ok: true,
    postId,
    status: outcome === "failed" ? "failed" : "scheduled",
    scheduledAt: scheduledAt.toISOString(),
    errorCode: row?.lastErrorCode ?? null,
  }
}

/** « Réessayer » : remet en file une publication en échec de CETTE entreprise et tente tout de suite. */
export async function retrySocialPost(companyId: number, postId: number, now = new Date()): Promise<boolean> {
  const cfg = getMetaConfig()
  const client = getProviderClient()
  if (!cfg || !client || !Number.isInteger(postId)) return false
  if (!(await store.retryPost(companyId, postId, now))) return false
  const post = await store.getPost(companyId, postId)
  if (post) {
    try {
      await publishPost(
        { id: post.id, companyId, caption: post.caption, mediaPaths: post.mediaPaths, attempts: 0 },
        publisherDeps(client, cfg.siteUrl, Date.now() + PUBLISH_BUDGET_MS),
      )
    } catch (e) {
      // Remise en file faite : l'état réel s'affiche dans le suivi (le cron reprend ou signale).
      console.error("[flow-social] retry_publish_failed", { kind: e instanceof Error ? e.name : "unknown" })
    }
  }
  return true
}

/** Cron : échecs « bloqués », publications dues, renouvellement des jetons. Sans configuration : rien. */
export async function runSocialCron(now = new Date(), clock: () => number = Date.now): Promise<{
  skipped?: "not_configured"
  stuck: number
  published: number
  retried: number
  failed: number
  refreshed: number
}> {
  const empty = { stuck: 0, published: 0, retried: 0, failed: 0, refreshed: 0 }
  const cfg = getMetaConfig()
  const client = getProviderClient()
  if (!cfg || !client) return { skipped: "not_configured", ...empty }

  const result = { ...empty }
  const startedAt = clock()
  const elapsed = () => clock() - startedAt
  result.stuck = await store.failStuckPosts(now)

  // Budget : la fonction (60 s) n'est jamais coupée en plein envoi ; le reste attend le passage suivant.
  const deps = publisherDeps(client, cfg.siteUrl, now.getTime() + CRON_CALL_BUDGET_MS)
  deps.now = () => new Date(now.getTime() + elapsed()) // même base de temps que la limite
  for (const post of await store.findDuePosts(now, CRON_BATCH)) {
    if (elapsed() >= CRON_START_BUDGET_MS) break
    const outcome = await publishPost(post, deps)
    if (outcome === "published") result.published++
    else if (outcome === "retry") result.retried++
    else if (outcome === "failed") result.failed++
  }

  // L133 : connexion unifiée → aucun renouvellement (le jeton daté expiré mène à « Reconnectez »).
  const toRefresh =
    getLoginMode(cfg) !== "unified"
      ? await store.findAccountsExpiringBefore(now, new Date(now.getTime() + REFRESH_BEFORE_MS))
      : []
  for (const account of toRefresh) {
    if (elapsed() >= CRON_CALL_BUDGET_MS) break
    const r = await refreshAccountToken(account, now, {
      client,
      decrypt: (c) => decryptSecret(c),
      encrypt: (p) => encryptSecret(p),
      saveToken: store.saveAccountToken,
    })
    if (r === "refreshed") result.refreshed++
  }
  return result
}
