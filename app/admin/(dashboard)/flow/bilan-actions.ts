"use server"

/**
 * L141 — Actions des bilans de Flow.
 *
 * SÉCURITÉ : `companyId` vient UNIQUEMENT de `requireCompanyMember(["OWNER", "ADMIN"])` ;
 * le droit `flow` est revérifié à chaque appel ; un super-admin en assistance est en
 * lecture seule. Toute valeur reçue du navigateur est validée.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { applyPriceFinding, undoPriceChange, type ChangeResult } from "@/lib/flow/bilans/apply"
import { isBilanKey, type BilanState } from "@/lib/flow/bilans/model"
import { updateBilanState } from "@/lib/flow/bilans/store"
import { localToday } from "@/lib/flow/daily/service"

const DENIED = "Action non autorisée."
const UNAVAILABLE = "Cette fonction est en cours d'installation. Réessayez dans quelques minutes."
const UNKNOWN = "Demande invalide."

async function flowTenant(): Promise<{ id: number; timezone: string | null } | null> {
  const { tenant, isSuperAdmin } = await requireCompanyMember(["OWNER", "ADMIN"])
  if (isSuperAdmin) return null
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) return null
  return (await canUseFeature(tenant.id, "flow")) ? { id: tenant.id, timezone: tenant.timezone ?? null } : null
}

/** Prix et durées modifiés : mêmes pages que l'écran « Prestations ». */
function refreshPrices() {
  for (const path of ["/admin/flow", "/admin/prestations", "/prestations", "/reservation"]) revalidatePath(path)
  revalidatePath("/", "layout")
}

export async function applyBilanChangeAction(input: { key: unknown; scope: unknown; fingerprint: unknown; confirmed: unknown }): Promise<ChangeResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (input?.confirmed !== true) return { ok: false, error: "Confirmez le changement avant de l'appliquer." }
  const { key, scope, fingerprint } = input
  if (typeof key !== "string" || typeof fingerprint !== "string" || !(scope === "all" || Number.isSafeInteger(scope))) {
    return { ok: false, error: UNKNOWN }
  }
  const now = new Date()
  const res = await applyPriceFinding(t.id, { key, scope: scope as "all" | number, fingerprint }, { today: localToday(now, t.timezone).date, now })
  if (res.ok) refreshPrices()
  return res
}

export async function undoBilanChangeAction(changeId: unknown): Promise<ChangeResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (!Number.isSafeInteger(changeId) || (changeId as number) <= 0) return { ok: false, error: UNKNOWN }
  const res = await undoPriceChange(t.id, changeId as number)
  if (res.ok) refreshPrices()
  return res
}

async function remember(change: (s: BilanState) => BilanState): Promise<ChangeResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  return (await updateBilanState(t.id, change)) ? { ok: true } : { ok: false, error: UNAVAILABLE }
}

/** « Pas maintenant » : le constat ne revient pas avant 30 jours. */
export async function refuseFindingAction(key: unknown): Promise<ChangeResult> {
  if (typeof key !== "string" || !/^(duration|rate|demand|region):[a-z0-9]{1,20}$|^option$/.test(key)) return { ok: false, error: UNKNOWN }
  const res = await remember((s) => ({ ...s, answers: { ...s.answers, [key]: { answer: "refused", at: new Date().toISOString() } } }))
  if (res.ok) revalidatePath("/admin/flow")
  return res
}

export async function muteBilanAction(bilan: unknown, muted: unknown): Promise<ChangeResult> {
  if (!isBilanKey(bilan) || typeof muted !== "boolean") return { ok: false, error: UNKNOWN }
  const res = await remember((s) => ({ ...s, muted: muted ? [...new Set([...s.muted, bilan])] : s.muted.filter((k) => k !== bilan) }))
  if (res.ok) revalidatePath("/admin/flow")
  return res
}

/** Fenêtre ouverte : le bilan n'est plus proposé pendant un moment (pas de rafraîchissement : la fenêtre reste ouverte). */
export async function markBilanSeenAction(bilan: unknown): Promise<ChangeResult> {
  if (!isBilanKey(bilan)) return { ok: false, error: UNKNOWN }
  return remember((s) => ({ ...s, seen: { ...s.seen, [bilan]: new Date().toISOString() } }))
}
