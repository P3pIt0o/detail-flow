import "server-only"
import { randomBytes } from "node:crypto"
import { resolveTxt } from "node:dns/promises"
import * as realStore from "./store"
import type { CompanyDomainRow } from "./store"
import { createVercelDomainsClient, type VercelDomainsClient } from "./vercel"
import {
  customDomainsEnabled,
  isWithinGrace,
  normalizeDomainInput,
  VERIFICATION_TXT_PREFIX,
} from "./shared"

/**
 * L92 — logique du domaine personnalisé. `companyId` vient TOUJOURS du serveur
 * (requireCompanyMember côté action, ligne de la table côté cron).
 * Dépendances injectables pour les tests (aucun réseau réel).
 */

export type DomainStore = Pick<
  typeof realStore,
  | "getCompanyDomain"
  | "isDomainActiveElsewhere"
  | "upsertPendingDomain"
  | "recordCheck"
  | "markVercelAdded"
  | "activateDomain"
  | "detachDomain"
  | "setEntitlementLost"
  | "listDomainsByStatus"
>

export type DomainDeps = {
  store: DomainStore
  vercel: VercelDomainsClient
  lookupTxt: (name: string) => Promise<string[]>
  hasRight: (companyId: number) => Promise<boolean>
  now: () => Date
  newToken: () => string
  rootDomain?: string
}

/** Délai maximal d'une lecture DNS TXT (un DNS lent ne doit jamais bloquer le cron). */
export const TXT_LOOKUP_TIMEOUT_MS = 5_000

/** Course entre une promesse et un délai : au-delà, renvoie `fallback`. */
export async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  try {
    return await Promise.race([p, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function defaultLookupTxt(name: string): Promise<string[]> {
  try {
    const records = await withTimeout(resolveTxt(name), TXT_LOOKUP_TIMEOUT_MS, [] as string[][])
    return records.map((parts) => parts.join(""))
  } catch {
    return []
  }
}

export function defaultDeps(): DomainDeps {
  return {
    store: realStore,
    vercel: createVercelDomainsClient(),
    lookupTxt: defaultLookupTxt,
    hasRight: async (companyId) => {
      const { canUseFeature } = await import("@/lib/licensing/enforce")
      return canUseFeature(companyId, "custom_domain")
    },
    now: () => new Date(),
    newToken: () => `df-${randomBytes(8).toString("hex")}`,
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
  }
}

export type CheckError = "txt_missing" | "dns_not_ready" | "taken" | "vercel_error"

export type ActionResult = { ok: true } | { ok: false; error: string }

const MESSAGES: Record<string, string> = {
  disabled: "Cette fonctionnalité n'est pas encore disponible.",
  no_right: "Votre formule n'inclut pas le domaine personnalisé.",
  active_exists: "Retirez d'abord votre domaine actuel.",
  taken: "Cette adresse est déjà utilisée par une autre page.",
  none: "Aucun domaine à vérifier.",
  vercel_not_configured: "La vérification est momentanément indisponible. Réessayez plus tard.",
}

export function errorMessage(code: string): string {
  return MESSAGES[code] ?? "Une erreur est survenue. Réessayez plus tard."
}

/** Saisie d'un domaine (état PENDING). Aucun appel Vercel à ce stade. */
export async function saveDomain(companyId: number, raw: unknown, deps: DomainDeps = defaultDeps()): Promise<ActionResult> {
  if (!customDomainsEnabled()) return { ok: false, error: MESSAGES.disabled }
  if (!(await deps.hasRight(companyId))) return { ok: false, error: MESSAGES.no_right }
  const parsed = normalizeDomainInput(raw, deps.rootDomain)
  if (!parsed.ok) return parsed
  const current = await deps.store.getCompanyDomain(companyId)
  if (current?.status === "ACTIVE") {
    if (current.domain === parsed.domain) return { ok: true }
    return { ok: false, error: MESSAGES.active_exists }
  }
  if (await deps.store.isDomainActiveElsewhere(parsed.domain, companyId)) return { ok: false, error: MESSAGES.taken }
  // Ancienne saisie déjà ajoutée à Vercel (preuve faite, DNS incomplet) : on la retire.
  // Jamais si une autre entreprise l'a activé entre-temps (même entrée Vercel).
  if (
    current?.status === "PENDING" &&
    current.vercelAddedAt &&
    current.domain !== parsed.domain &&
    !(await deps.store.isDomainActiveElsewhere(current.domain, companyId))
  ) {
    await deps.vercel.removeDomain(current.domain)
  }
  await deps.store.upsertPendingDomain(companyId, parsed.domain, deps.newToken(), deps.now())
  return { ok: true }
}

/**
 * Vérifie le domaine EN ATTENTE de l'entreprise : preuve TXT d'abord (sans elle,
 * aucun appel Vercel), puis ajout au projet Vercel, puis état DNS. Active si tout est bon.
 */
export async function verifyRow(row: CompanyDomainRow, deps: DomainDeps): Promise<"active" | CheckError> {
  const now = deps.now()
  const companyId = row.companyId
  const txt = await deps.lookupTxt(`${VERIFICATION_TXT_PREFIX}.${row.domain}`)
  if (!txt.some((v) => v.trim() === row.verificationToken)) {
    await deps.store.recordCheck(companyId, "txt_missing", now)
    return "txt_missing"
  }
  if (await deps.store.isDomainActiveElsewhere(row.domain, companyId)) {
    await deps.store.recordCheck(companyId, "taken", now)
    return "taken"
  }
  if (!row.vercelAddedAt) {
    const added = await deps.vercel.addDomain(row.domain)
    if (!added.ok) {
      await deps.store.recordCheck(companyId, "vercel_error", now)
      return "vercel_error"
    }
    await deps.store.markVercelAdded(companyId, row.domain, now)
  }
  let state = await deps.vercel.getDomainState(row.domain)
  if (!state.ok && state.status === 404 && row.vercelAddedAt) {
    // Entrée Vercel disparue (retirée par une autre entreprise) : on la rajoute une fois.
    const readded = await deps.vercel.addDomain(row.domain)
    if (readded.ok) {
      await deps.store.markVercelAdded(companyId, row.domain, now)
      state = await deps.vercel.getDomainState(row.domain)
    }
  }
  if (!state.ok) {
    await deps.store.recordCheck(companyId, "vercel_error", now)
    return "vercel_error"
  }
  if (!state.value.verified || state.value.misconfigured) {
    await deps.store.recordCheck(companyId, "dns_not_ready", now)
    return "dns_not_ready"
  }
  const activated = await deps.store.activateDomain(companyId, row.domain, now)
  if (activated === "taken") {
    await deps.store.recordCheck(companyId, "taken", now)
    return "taken"
  }
  return activated === "ok" ? "active" : "dns_not_ready"
}

/** Bouton « Vérifier maintenant ». */
export async function verifyNow(
  companyId: number,
  deps: DomainDeps = defaultDeps(),
): Promise<{ ok: true; result: "active" | CheckError } | { ok: false; error: string }> {
  if (!customDomainsEnabled()) return { ok: false, error: MESSAGES.disabled }
  if (!(await deps.hasRight(companyId))) return { ok: false, error: MESSAGES.no_right }
  const row = await deps.store.getCompanyDomain(companyId)
  if (!row || row.status !== "PENDING") return { ok: false, error: MESSAGES.none }
  return { ok: true, result: await verifyRow(row, deps) }
}

/** Retire le domaine de l'entreprise (Vercel d'abord si besoin), ligne conservée. */
export async function removeDomain(companyId: number, deps: DomainDeps = defaultDeps()): Promise<ActionResult> {
  if (!customDomainsEnabled()) return { ok: false, error: MESSAGES.disabled }
  const row = await deps.store.getCompanyDomain(companyId)
  if (!row || row.status === "DETACHED") return { ok: true }
  const sharedWithActive =
    row.status === "PENDING" && (await deps.store.isDomainActiveElsewhere(row.domain, companyId))
  if ((row.vercelAddedAt || row.status === "ACTIVE") && !sharedWithActive) {
    const removed = await deps.vercel.removeDomain(row.domain)
    if (!removed.ok) return { ok: false, error: errorMessage(removed.error) }
  }
  await deps.store.detachDomain(companyId, deps.now())
  return { ok: true }
}

const CRON_BATCH = 50
/**
 * Budget de temps de la passe domaines : au-delà, la boucle s'arrête et reprend au
 * passage suivant (tri par lastCheckedAt). Les notifications passent avant elle.
 */
export const CRON_TIME_BUDGET_MS = 20_000

export type CronResult =
  | { ran: false; reason: "disabled" | "migration_pending" }
  | { ran: true; checked: number; activated: number; graceStarted: number; graceCancelled: number; detached: number }

/** Passe du cron (30 min) : délai de grâce, détachement, vérification des domaines en attente. */
export async function processCustomDomains(deps?: DomainDeps): Promise<CronResult> {
  if (!customDomainsEnabled()) return { ran: false, reason: "disabled" }
  const d = deps ?? defaultDeps()
  const out = { ran: true as const, checked: 0, activated: 0, graceStarted: 0, graceCancelled: 0, detached: 0 }
  let active: CompanyDomainRow[]
  let pending: CompanyDomainRow[]
  try {
    active = await d.store.listDomainsByStatus("ACTIVE", CRON_BATCH * 4)
    pending = await d.store.listDomainsByStatus("PENDING", CRON_BATCH)
  } catch (e) {
    if (realStore.isMissingTableError(e)) return { ran: false, reason: "migration_pending" }
    throw e
  }

  const startedAt = d.now().getTime()
  const overBudget = () => d.now().getTime() - startedAt >= CRON_TIME_BUDGET_MS

  for (const row of active) {
    if (overBudget()) return out
    try {
      const now = d.now()
      // Passage noté (erreur conservée) : la ligne repart en fin de file, aucun domaine actif n'est oublié.
      await d.store.recordCheck(row.companyId, row.lastCheckError ?? null, now)
      const right = await d.hasRight(row.companyId)
      if (right) {
        if (row.entitlementLostAt) {
          await d.store.setEntitlementLost(row.companyId, null, now)
          out.graceCancelled++
        }
        continue
      }
      if (!row.entitlementLostAt) {
        await d.store.setEntitlementLost(row.companyId, now, now)
        out.graceStarted++
        continue
      }
      if (!isWithinGrace(row.entitlementLostAt, now)) {
        const removed = await d.vercel.removeDomain(row.domain)
        if (!removed.ok) continue // réessayé au prochain passage ; déjà non servi (grâce expirée)
        await d.store.detachDomain(row.companyId, now)
        out.detached++
      }
    } catch (e) {
      console.error("[custom-domains] cron_active_error", { kind: e instanceof Error ? e.name : "unknown" })
    }
  }

  for (const row of pending) {
    if (overBudget()) return out
    try {
      if (!(await d.hasRight(row.companyId))) {
        // Passage noté (erreur conservée) : ne reste pas en tête de file.
        await d.store.recordCheck(row.companyId, row.lastCheckError ?? null, d.now())
        continue
      }
      out.checked++
      if ((await verifyRow(row, d)) === "active") out.activated++
    } catch (e) {
      console.error("[custom-domains] cron_pending_error", { kind: e instanceof Error ? e.name : "unknown" })
    }
  }
  return out
}
