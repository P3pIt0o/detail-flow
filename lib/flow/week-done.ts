/**
 * L151 — « Cette semaine, Flow a travaillé pour vous » : fichier PUR. Reçoit les VRAIS comptes des
 * 7 derniers jours (jamais estimés) et les textes du pack ; rien à montrer → null (encadré absent).
 */
export const WEEK_DONE_KEYS = ["reviews", "followups", "emails", "rain", "posts"] as const
export type WeekDoneKey = (typeof WEEK_DONE_KEYS)[number]
export type WeekDoneCounts = Record<WeekDoneKey, number>

export type WeekDoneTexts = {
  title: string
  /** Phrase au singulier ou au pluriel (« 1 demande d'avis envoyée », « 3 demandes d'avis envoyées »). */
  line: Record<WeekDoneKey, (n: number) => string>
  /** Libellé court d'une tuile de la page Flow. */
  tile: Record<WeekDoneKey, string>
}

export type WeekDoneView = {
  title: string
  lines: string[]
  /** 3 tuiles au plus, les comptes non nuls. */
  tiles: Array<{ key: WeekDoneKey; value: number; label: string }>
}

/** Une valeur illisible ou négative vaut 0 : jamais de chiffre inventé. */
const clean = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)

export function buildWeekDone(counts: Partial<Record<WeekDoneKey, unknown>> | null | undefined, t: WeekDoneTexts): WeekDoneView | null {
  const done = WEEK_DONE_KEYS.map((key) => ({ key, value: clean(counts?.[key]) })).filter((d) => d.value > 0)
  if (done.length === 0) return null
  return {
    title: t.title,
    lines: done.map((d) => t.line[d.key](d.value)),
    tiles: done.slice(0, 3).map((d) => ({ ...d, label: t.tile[d.key] })),
  }
}

export const WEEK_DAYS = 7
