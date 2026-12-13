import "server-only"
import { sendEmail } from "@/lib/email/send"
import { getLoginMode, getMetaConfig, REFRESH_BEFORE_MS } from "@/lib/flow/social/config"
import { decryptSecret, encryptSecret } from "@/lib/flow/social/crypto"
import { refreshAccountToken } from "@/lib/flow/social/publisher"
import { getProviderClient } from "@/lib/flow/social/service"
import { signedMediaUrl } from "@/lib/flow/social/signing"
import { failureMessage, KIND_LABELS, cleanKey, SLOT_LABELS, validatePost, type FailureCode, type PlatformSlot, type QueuedPlatformPost } from "./model"
import { publishPlatformPost, type PlatformPublisherDeps } from "./publisher"
import * as store from "./store"

/** L182 — opérations du planificateur plateforme. L'appelant a déjà vérifié super-admin ou secret. */

export type ScheduleResult =
  | { ok: true; id: number; status: string; scheduledAt: string; duplicate: boolean }
  | { ok: false; httpStatus: 400 | 409 | 503; error: string }

const same = (row: { id: number; status: string; scheduledAt: Date }): ScheduleResult => ({
  ok: true,
  id: row.id,
  status: row.status,
  scheduledAt: row.scheduledAt.toISOString(),
  duplicate: true,
})

export async function schedulePost(input: unknown, createdByUserId: string, now = new Date()): Promise<ScheduleResult> {
  try {
    // La clé d'abord : un renvoi tardif retrouve sa publication au lieu d'un « date passée ».
    const key = cleanKey((input as { idempotencyKey?: unknown } | null)?.idempotencyKey)
    const known = key ? await store.findByKey(key) : null
    if (known) return same(known)

    const checked = validatePost(input, now)
    if (!checked.ok) return { ok: false, httpStatus: 400, error: checked.error }
    const post = checked.value
    if (!(await store.getAccount(post.slot))) {
      return { ok: false, httpStatus: 409, error: `Connectez d'abord le compte Instagram ${SLOT_LABELS[post.slot]}.` }
    }
    const id = await store.insertPost({ ...post, createdByUserId })
    if (id !== null) {
      return { ok: true, id, status: "scheduled", scheduledAt: post.scheduledAt.toISOString(), duplicate: false }
    }
    const row = await store.findByKey(post.idempotencyKey)
    if (row) return same(row)
    throw new Error("insert_conflict")
  } catch (e) {
    console.error("[platform-social] schedule_failed", { kind: e instanceof Error ? e.name : "unknown" })
    return { ok: false, httpStatus: 503, error: "Enregistrement impossible. Vérifiez que la migration L182 est appliquée." }
  }
}

/**
 * Enregistre un compte connecté. Refus (false) s'il occupe déjà l'autre emplacement, ou si celui-ci est relié à un
 * autre compte : les publications programmées partiraient ailleurs (« Déconnecter » d'abord les annule).
 */
export async function connectAccount(slot: PlatformSlot, input: Parameters<typeof store.saveAccount>[1]): Promise<boolean> {
  const { accounts } = await store.listAccounts()
  if (accounts.some((a) => (a.slot === slot) !== (a.providerUserId === input.providerUserId))) return false
  await store.saveAccount(slot, input)
  return true
}

/** E-mail aux super-admins à chaque échec définitif. Ne lève jamais. */
export async function notifyFailure(post: Pick<QueuedPlatformPost, "id" | "slot" | "kind">, code: FailureCode): Promise<void> {
  const to = (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  if (to.length === 0) return
  const what = `${KIND_LABELS[post.kind]} ${SLOT_LABELS[post.slot]} n° ${post.id}`
  try {
    const r = await sendEmail({
      to,
      subject: `Publication Instagram en échec : ${what}`,
      html: `<p>${what} n'a pas été publiée.</p><p>${failureMessage(code)}</p><p>Détail : Super-admin, onglet Réseaux.</p>`,
    })
    if (!r.ok) console.warn("[platform-social] failure_email_not_sent", { postId: post.id })
  } catch {
    console.warn("[platform-social] failure_email_not_sent", { postId: post.id })
  }
}

/** Cron (maxDuration 300 s) : aucun nouvel envoi après 150 s, aucun appel à Meta commencé après 240 s. */
const START_BUDGET_MS = 150_000
const CALL_BUDGET_MS = 240_000
const BATCH = 4

export async function runPlatformCron(now = new Date(), clock: () => number = Date.now) {
  const result = { stuck: 0, published: 0, retried: 0, failed: 0, refreshed: 0 }
  const cfg = getMetaConfig()
  const client = getProviderClient()
  if (!cfg || !client) return { skipped: "not_configured" as const, ...result }

  const startedAt = clock()
  const elapsed = () => clock() - startedAt
  const current = () => new Date(now.getTime() + elapsed())

  for (const post of await store.failStuckPosts(now)) {
    result.stuck++
    await notifyFailure(post, "check_instagram")
  }

  const deps: PlatformPublisherDeps = {
    client,
    deadline: now.getTime() + CALL_BUDGET_MS,
    claim: store.claimPost,
    getAccount: store.getAccount,
    saveContainer: store.saveContainer,
    markPublished: store.markPublished,
    savePermalink: store.savePermalink,
    markRetry: store.markRetry,
    markFailed: store.markFailed,
    notifyFailure,
    decrypt: (c) => decryptSecret(c),
    mediaUrl: (p) => signedMediaUrl(cfg.siteUrl, p, current()),
    now: current,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  }
  for (const post of await store.findDuePosts(now, BATCH)) {
    if (elapsed() >= START_BUDGET_MS) break
    try {
      const outcome = await publishPlatformPost(post, deps)
      if (outcome === "published") result.published++
      else if (outcome === "retry") result.retried++
      else if (outcome === "failed") result.failed++
    } catch (e) {
      // Écriture base en échec : la ligne reste « en cours » et sera signalée, les suivantes partent.
      console.error("[platform-social] publish_failed", { postId: post.id, kind: e instanceof Error ? e.name : "unknown" })
    }
  }

  if (getLoginMode(cfg) !== "unified") {
    for (const account of await store.findAccountsExpiringBefore(now, new Date(now.getTime() + REFRESH_BEFORE_MS))) {
      if (elapsed() >= CALL_BUDGET_MS) break
      const r = await refreshAccountToken({ ...account, companyId: 0 }, now, {
        client,
        decrypt: (c) => decryptSecret(c),
        encrypt: (p) => encryptSecret(p),
        saveToken: (_company, id, cipher, expiresAt, at) => store.saveAccountToken(id, cipher, expiresAt, at),
      })
      if (r === "refreshed") result.refreshed++
    }
  }
  return result
}
