import "server-only"

/**
 * L121 — opérations sur les fiches prospects (appelées par les actions
 * serveur, qui ont déjà vérifié session, rôle et droit). Chaque identifiant
 * reçu est relu chez l'entreprise avant toute écriture.
 */
import { nextFollowupState, parseProspectInput } from "./rules"
import { deleteProspect, getProspect, insertProspect, updateProspect } from "./store"

export type ServiceResult = { ok: true; id?: number } | { ok: false; error: string }

const NOT_FOUND: ServiceResult = { ok: false, error: "Ce prospect n'existe plus." }

/** Ajout manuel. Étape de départ « À contacter », sans relance. */
export async function createProspect(companyId: number, raw: unknown): Promise<ServiceResult> {
  const parsed = parseProspectInput(raw)
  if (!parsed.ok) return parsed
  const d = parsed.data
  const id = await insertProspect(companyId, { ...d, siret: null })
  return id ? { ok: true, id } : { ok: false, error: "Ajout impossible." }
}

export async function saveProspect(companyId: number, id: unknown, raw: unknown, now: Date = new Date()): Promise<ServiceResult> {
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return NOT_FOUND
  const parsed = parseProspectInput(raw)
  if (!parsed.ok) return parsed
  const prev = await getProspect(companyId, id)
  if (!prev) return NOT_FOUND
  const next = nextFollowupState(prev, parsed.data, now)
  const ok = await updateProspect(companyId, id, parsed.data, next)
  return ok ? { ok: true, id } : NOT_FOUND
}

export async function removeProspect(companyId: number, id: unknown): Promise<ServiceResult> {
  if (typeof id !== "number") return NOT_FOUND
  return (await deleteProspect(companyId, id)) ? { ok: true } : NOT_FOUND
}

/** Export CSV des prospects de l'entreprise (séparateur « ; », tableur français). */
export function prospectsToCsv(rows: Array<Record<string, string | null>>): string {
  const cols = ["Nom", "Type", "SIRET", "Adresse", "Contact", "Téléphone", "E-mail", "Étape", "Prochaine action", "Date", "Note"]
  const cell = (v: string | null) => {
    let s = (v ?? "").replace(/\r?\n/g, " ")
    // Formules de tableur neutralisées (=, +, -, @ en tête).
    if (/^[=+\-@]/.test(s)) s = `'${s}`
    return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.join(";"), ...rows.map((r) => cols.map((c) => cell(r[c] ?? null)).join(";"))].join("\r\n")
}
