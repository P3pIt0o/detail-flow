/**
 * L129 — Débrief de fin de visite « en 20 secondes » (fichier PUR, aucun mot métier).
 * Durée (comme prévu / plus long / plus court), soucis (liste du pack, plusieurs
 * choix, aucun = liste vide), note libre facultative (dictée au clavier).
 */

export const DEBRIEF_DURATIONS = ["as_planned", "longer", "shorter"] as const
export type DebriefDuration = (typeof DEBRIEF_DURATIONS)[number]
export const DEBRIEF_NOTE_MAX = 500

export type DebriefInput = { duration: DebriefDuration; issues: string[]; note: string | null }

/** L141 — temps réellement passé, facultatif : `null` si vide, sinon entier de 1 à 1440 minutes. */
export function parseRealMinutes(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw == null || raw === "") return { ok: true, value: null }
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,4}$/.test(raw) ? Number(raw) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 1440
    ? { ok: true, value: n }
    : { ok: false, error: "Temps passé invalide : de 1 à 1440 minutes." }
}

export type DebriefTip = { theme: string; titre: string; texte: string; declencheur: string }

export type FlowDebriefPack = {
  title: string
  durationLabel: string
  issueLabel: string
  durations: Record<DebriefDuration, string>
  noIssue: string
  issues: Array<{ key: string; label: string }>
  notePlaceholder: string
  save: string
  saved: string
  /** Déclencheurs de la banque de conseils, par souci ou pour « plus long ». */
  triggers: Record<string, string[]>
  /** Soucis qui justifient de proposer un supplément. */
  surchargeIssues: string[]
  surchargeCta: string
  durationCta: string
  noThanks: string
  manufacturer: string
  tips: DebriefTip[]
  missingTitle: string
}

/** Valide le débrief reçu du navigateur ; toute valeur inconnue est refusée. */
export function parseDebrief(
  raw: { duration?: unknown; issues?: unknown; note?: unknown } | null | undefined,
  issueKeys: readonly string[],
): { ok: true; value: DebriefInput } | { ok: false; error: string } {
  if (!raw || !(DEBRIEF_DURATIONS as readonly unknown[]).includes(raw.duration)) return { ok: false, error: "Choix invalide." }
  const list = raw.issues ?? []
  if (!Array.isArray(list) || list.length > issueKeys.length) return { ok: false, error: "Choix invalide." }
  for (const k of list) if (typeof k !== "string" || !issueKeys.includes(k)) return { ok: false, error: "Choix invalide." }
  if (raw.note != null && typeof raw.note !== "string") return { ok: false, error: "Note invalide." }
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, DEBRIEF_NOTE_MAX) : ""
  return {
    ok: true,
    value: { duration: raw.duration as DebriefDuration, issues: issueKeys.filter((k) => list.includes(k)), note: note || null },
  }
}

export type DebriefFollowUp = {
  tip: { title: string; text: string } | null
  suggestions: Array<{ kind: "surcharge" | "duration"; label: string; href: string }>
}

/** Soucis du débrief dans l'ordre de priorité, « plus long » en dernier. */
export const debriefKeys = (d: DebriefInput): string[] => [...d.issues, ...(d.duration === "longer" ? ["longer"] : [])]

/**
 * Après enregistrement : un conseil de la banque SEULEMENT s'il colle au souci
 * signalé (ou à une durée plus longue), et les gestes utiles (supplément, durée).
 */
export function debriefFollowUp(d: DebriefInput, pack: FlowDebriefPack, opts: { tip?: boolean; surchargeListed?: boolean } = {}): DebriefFollowUp {
  const keys = debriefKeys(d)
  let tip: DebriefFollowUp["tip"] = null
  // L155 : `tip: false` → l'astuce vient de la mémoire des astuces (jamais deux fois la même).
  for (const k of opts.tip === false ? [] : keys) {
    const wanted = pack.triggers[k] ?? []
    const found = pack.tips.find((t) => wanted.includes(t.declencheur))
    if (found) {
      tip = { title: found.titre, text: found.texte }
      break
    }
  }
  const suggestions: DebriefFollowUp["suggestions"] = []
  // L155 : supplément déjà présent dans les prestations → pas de proposition en double.
  const surchargeKey = d.issues.find((k) => pack.surchargeIssues.includes(k))
  if (!opts.surchargeListed && surchargeKey) {
    const issue = pack.issues.find((i) => i.key === surchargeKey)
    suggestions.push({ kind: "surcharge", label: issue ? `${pack.surchargeCta} « ${issue.label.toLowerCase()} »` : pack.surchargeCta, href: "/admin/prestations" })
  }
  if (d.duration === "longer") suggestions.push({ kind: "duration", label: pack.durationCta, href: "/admin/prestations" })
  return { tip, suggestions }
}
