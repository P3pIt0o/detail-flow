"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProspectsPack } from "@/lib/flow/pack"
import { getFlowProfile } from "@/lib/flow/server"
import { firstNameOf, prospectView, type ProspectView } from "@/lib/flow/angles"
import {
  PROSPECT_ERRORS,
  PROSPECT_FOLLOW_UP_DAYS,
  clampRadiusKm,
  isProspectStatus,
  placesMaxPerDay,
  placesMaxResults,
  runProspectSearch,
} from "@/lib/flow/prospects"
import {
  listFlowProspects,
  loadProspectSetup,
  markFlowProspect,
  prospectsReady,
  remainingSearches,
  reserveProspectSearch,
  releaseProspectSearch,
  saveFoundProspects,
} from "@/lib/flow/prospects-store"

/**
 * L126 — Actions de la prospection Flow. `companyId` vient UNIQUEMENT de la
 * session (requireCompanyMember) ; droit `flow` vérifié côté serveur à chaque
 * appel (même règle que la page Flow) ; un prospect reçu du navigateur est
 * re-vérifié comme appartenant au tenant. Rien n'est envoyé à personne.
 */

export type ProspectSearchResult =
  | { ok: true; added: number; existing: number; plural: string; remaining: number; prospects: ProspectView[] }
  | { ok: false; error: string; needsAddress?: boolean }

export type ProspectMarkResult = { ok: true; message: string } | { ok: false; error: string }

type Tenant = { id: number; timezone: string; name: string; userId: string | null; firstName: string | null }

/** Tenant de la session, ou le message de refus. */
async function prospectTenant(): Promise<Tenant | string> {
  const ctx = await requireCompanyMember()
  const { tenant } = ctx
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) return PROSPECT_ERRORS.denied
  if (!(await canUseFeature(tenant.id, "flow"))) return PROSPECT_ERRORS.denied
  // Autorisation « Prospection » retirée par le pro dans ses réponses Flow : aucune recherche ni suivi.
  if ((await getFlowProfile(tenant.id))?.permissions.prospecting === false) return PROSPECT_ERRORS.notAllowed
  const userId = ctx.user?.id
  return {
    id: tenant.id,
    timezone: tenant.timezone || "Europe/Paris",
    name: tenant.name ?? "",
    userId: typeof userId === "string" ? userId : null,
    // Prénom du membre connecté (session) pour le message de visite.
    firstName: firstNameOf(ctx.user?.name),
  }
}

function today(timezone: string, now: Date): string {
  try {
    return now.toLocaleDateString("en-CA", { timeZone: timezone })
  } catch {
    return now.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" })
  }
}

function refresh() {
  revalidatePath("/admin")
  revalidatePath("/admin/flow")
  revalidatePath("/admin/flow/prospects")
  revalidatePath("/admin/leads")
}

export async function searchProspectsAction(input: { category: unknown; radiusKm: unknown }): Promise<ProspectSearchResult> {
  const t = await prospectTenant()
  if (typeof t === "string") return { ok: false, error: t }
  const texts = getFlowProspectsPack()
  const category = texts.categories.find((c) => c.id === input?.category)
  if (!category) return { ok: false, error: PROSPECT_ERRORS.unknownCategory }
  const now = new Date()
  const day = today(t.timezone, now)
  const maxPerDay = placesMaxPerDay()
  const setup = await loadProspectSetup(t.id, t.name)
  const res = await runProspectSearch({
    key: process.env.GOOGLE_MAPS_API_KEY,
    center: setup.center,
    query: category.query,
    radiusKm: clampRadiusKm(input?.radiusKm),
    maxResults: placesMaxResults(),
    maxPerDay,
    ready: () => prospectsReady(),
    reserve: () => reserveProspectSearch(t.id, day, maxPerDay),
    release: () => releaseProspectSearch(t.id, day),
    save: (found) => saveFoundProspects(t.id, category.id, found),
  })
  if (!res.ok) return { ok: false, error: res.error, needsAddress: res.reason === "no_address" }
  refresh()
  // Résultats de cette recherche déjà dans les prospects Flow du tenant (nouveaux ou non), relus en base.
  const found = await listFlowProspects(t.id, now, { placeIds: res.prospects.map((p) => p.placeId) })
  return {
    ok: true,
    added: res.added,
    existing: res.existing,
    plural: category.plural,
    remaining: (await remainingSearches(t.id, day, maxPerDay)) ?? maxPerDay,
    prospects: found.map((p) => prospectView(p, texts, { ...setup, firstName: t.firstName })),
  }
}

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

export async function markProspectAction(leadId: unknown, status: unknown): Promise<ProspectMarkResult> {
  const t = await prospectTenant()
  if (typeof t === "string") return { ok: false, error: t }
  const id = Number(leadId)
  if (!Number.isInteger(id) || id <= 0 || !isProspectStatus(status)) return { ok: false, error: PROSPECT_ERRORS.notFound }
  let res: { nextFollowUpAt: Date | null } | null
  try {
    res = await markFlowProspect(t.id, id, status, new Date(), t.userId)
  } catch {
    return { ok: false, error: PROSPECT_ERRORS.notReady }
  }
  if (!res) return { ok: false, error: PROSPECT_ERRORS.notFound }
  refresh()
  if (res.nextFollowUpAt) {
    const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: t.timezone }).format(res.nextFollowUpAt)
    return { ok: true, message: `Relance prévue ${WEEKDAYS.includes(weekday) ? weekday : `dans ${PROSPECT_FOLLOW_UP_DAYS} jours`}.` }
  }
  return { ok: true, message: "C'est noté." }
}
