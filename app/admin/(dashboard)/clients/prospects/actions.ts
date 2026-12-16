"use server"

/**
 * L121 — actions de la prospection pro.
 * L'entreprise vient UNIQUEMENT de la session (`requireCompanyMember`), réservée
 * au gérant (un employé est refusé). Droit `pro_prospecting` revérifié côté
 * serveur à CHAQUE action. Tout identifiant reçu est relu chez l'entreprise.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { prospectionSchemaReady } from "@/lib/prospection/store"
import { addFromSearch, searchPros, SEARCH_ERROR_LABELS, type SearchHit } from "@/lib/prospection/search"
import { createProspect, removeProspect, saveProspect } from "@/lib/prospection/service"

/** Prospection : gérant seulement (un employé ne voit pas les prospects). */
const PROSPECT_MANAGERS: Role[] = ["OWNER", "ADMIN"]

export type ProspectActionResult = { ok: boolean; message?: string; id?: number }
export type SearchActionResult =
  | { ok: true; results: SearchHit[]; cached: boolean; note: string | null }
  | { ok: false; message: string }

const FORBIDDEN = { ok: false as const, message: "La prospection pro n'est pas incluse dans votre offre." }
const UNAVAILABLE = { ok: false as const, message: "La prospection pro est indisponible pour le moment." }

async function guard(): Promise<{ companyId: number } | { ok: false; message: string }> {
  const { tenant } = await requireCompanyMember(PROSPECT_MANAGERS)
  if (!(await canUseFeature(tenant.id, "pro_prospecting"))) return FORBIDDEN
  if (!(await prospectionSchemaReady())) return UNAVAILABLE
  return { companyId: tenant.id }
}

function refresh(id?: number) {
  revalidatePath("/admin")
  revalidatePath("/admin/clients/prospects")
  if (id) revalidatePath(`/admin/clients/prospects/${id}`)
}

export async function searchProsAction(target: string, radiusKm: number): Promise<SearchActionResult> {
  const g = await guard()
  if (!("companyId" in g)) return g
  const r = await searchPros(g.companyId, target, radiusKm)
  return r.ok ? r : { ok: false, message: SEARCH_ERROR_LABELS[r.reason] }
}

export async function addProspectFromSearchAction(siret: string): Promise<ProspectActionResult> {
  const g = await guard()
  if (!("companyId" in g)) return g
  const r = await addFromSearch(g.companyId, siret)
  if (!r.ok) {
    return { ok: false, message: r.reason === "duplicate" ? "Déjà dans votre liste." : "Relancez la recherche puis réessayez." }
  }
  refresh()
  return { ok: true, id: r.id, message: "Ajouté à votre liste" }
}

export async function createProspectAction(input: unknown): Promise<ProspectActionResult> {
  const g = await guard()
  if (!("companyId" in g)) return g
  const r = await createProspect(g.companyId, input)
  if (!r.ok) return { ok: false, message: r.error }
  refresh()
  return { ok: true, id: r.id }
}

export async function saveProspectAction(id: number, input: unknown): Promise<ProspectActionResult> {
  const g = await guard()
  if (!("companyId" in g)) return g
  const r = await saveProspect(g.companyId, id, input)
  if (!r.ok) return { ok: false, message: r.error }
  refresh(id)
  return { ok: true, id, message: "Enregistré" }
}

export async function deleteProspectAction(id: number): Promise<ProspectActionResult> {
  const g = await guard()
  if (!("companyId" in g)) return g
  const r = await removeProspect(g.companyId, id)
  if (!r.ok) return { ok: false, message: r.error }
  refresh()
  return { ok: true }
}
