/**
 * L155 — Choix des astuces (pur, neutre). Une par semaine, jamais deux fois la même,
 * jamais un thème écarté ; une seule ligne au bon moment, par souci.
 */
import { normText, tipById, tipId, type FlowTip, type FlowTipsPack, type TipsState } from "./model"

export type TipSignals = {
  /** Soucis signalés au débrief la semaine précédente, avec leur nombre. */
  issueCounts: Record<string, number>
  /** Noms des prestations faites récemment. */
  serviceNames: string[]
  month: number
}

/** Astuces encore proposables : jamais vues, thème non écarté. */
export function availableTips(pack: FlowTipsPack, state: TipsState): FlowTip[] {
  return pack.tips.filter((t) => !state.seen.includes(tipId(t)) && !state.dismissedThemes.includes(t.theme))
}

function score(pack: FlowTipsPack, t: FlowTip, s: TipSignals, names: string): number {
  let n = 0
  for (const [issue, count] of Object.entries(s.issueCounts)) {
    if (count > 0 && (pack.triggers[issue] ?? []).includes(t.declencheur)) n += 1000 + count
  }
  if (pack.serviceThemes.some((g) => g.themes.includes(t.theme) && g.words.some((w) => names.includes(normText(w))))) n += 100
  if ((pack.seasonThemes[s.month] ?? []).includes(t.theme)) n += 10
  return n
}

/** Soucis de la semaine précédente, puis prestations faites, puis saison ; sans donnée : astuces pour débuter. */
export function chooseWeekTip(pack: FlowTipsPack, state: TipsState, signals: TipSignals): FlowTip | null {
  const pool = availableTips(pack, state)
  if (pool.length === 0) return null
  const names = normText(signals.serviceNames.join(" "))
  let best: FlowTip | null = null
  let bestScore = 0
  for (const t of pool) {
    const sc = score(pack, t, signals, names)
    if (sc > bestScore) {
      best = t
      bestScore = sc
    }
  }
  if (best) return best
  for (const title of pack.beginnerTips) {
    const found = pool.find((t) => t.titre === title)
    if (found) return found
  }
  return pool[0]
}

export type WeekCard = { tip: FlowTip | null; state: TipsState; changed: boolean }

/**
 * Carte de la semaine : la même toute la semaine (mémorisée), nouvelle le lundi.
 * Interrupteur coupé → rien. Carte fermée, traitée ou thème écarté → rien jusqu'à lundi.
 */
export function pickWeekCard(pack: FlowTipsPack, state: TipsState, weekKey: string, signals: () => TipSignals): WeekCard {
  if (!state.enabled) return { tip: null, state, changed: false }
  if (state.weekKey === weekKey) {
    const tip = tipById(pack, state.weekTipId)
    const hidden = !tip || state.weekClosed || state.seen.includes(tipId(tip)) || state.dismissedThemes.includes(tip.theme)
    return { tip: hidden ? null : tip, state, changed: false }
  }
  const tip = chooseWeekTip(pack, state, signals())
  const next: TipsState = { ...state, weekKey, weekTipId: tip ? tipId(tip) : null, weekClosed: false }
  return { tip, state: next, changed: true }
}

/** Astuce au bon moment : première astuce non vue et non écartée pour le premier souci qui en a une. */
export function momentTip(pack: FlowTipsPack, state: TipsState, keys: string[]): FlowTip | null {
  if (!state.enabled) return null
  const pool = availableTips(pack, state)
  for (const k of keys) {
    const wanted = pack.triggers[k] ?? []
    const found = pool.find((t) => wanted.includes(t.declencheur))
    if (found) return found
  }
  return null
}

/** Un supplément du même nom existe déjà parmi les prestations ? (tous les soucis concernés doivent l'avoir) */
export function surchargeExists(pack: FlowTipsPack, issues: string[], serviceNames: string[]): boolean {
  const names = normText(serviceNames.join(" | "))
  const concerned = issues.filter((k) => (pack.surchargeNameWords[k] ?? []).length > 0)
  return concerned.length > 0 && concerned.every((k) => pack.surchargeNameWords[k].some((w) => names.includes(normText(w))))
}
