import "server-only"

/**
 * L155 — orchestration des astuces. Aucun envoi (ni SMS, ni e-mail, ni notification) :
 * tout se lit à l'écran. Ne lève jamais pour la carte et l'astuce au bon moment.
 */
import { momentTip, pickWeekCard, surchargeExists, type TipSignals } from "./choose"
import { applyAnswer, markSeen, monthOf, previousWeekKey, tipById, weekKeyOf, type FlowTip, type FlowTipsPack, type TipAnswer } from "./model"
import { doneServiceNames, issueCountsBetween, readTipsState, serviceNamesOf, writeTipsState } from "./store"

const DAY = 24 * 3600 * 1000
const NO_SIGNALS = (now: Date, tz: string | null | undefined): TipSignals => ({ issueCounts: {}, serviceNames: [], month: monthOf(now, tz) })

/** Carte « Astuce de la semaine » (choisie et mémorisée au premier affichage de la semaine). */
export async function loadWeekTip(companyId: number, pack: FlowTipsPack, timeZone: string | null | undefined, now = new Date()): Promise<FlowTip | null> {
  try {
    const state = await readTipsState(companyId)
    if (!state || !state.enabled) return null
    const weekKey = weekKeyOf(now, timeZone)
    if (state.weekKey === weekKey) return pickWeekCard(pack, state, weekKey, () => NO_SIGNALS(now, timeZone)).tip
    // Nouvelle semaine : signaux réels (soucis de la semaine précédente, prestations faites).
    const [issueCounts, serviceNames] = await Promise.all([
      issueCountsBetween(companyId, new Date(Date.parse(previousWeekKey(weekKey))), new Date(Date.parse(weekKey))),
      doneServiceNames(companyId, new Date(now.getTime() - 30 * DAY)),
    ])
    const card = pickWeekCard(pack, state, weekKey, () => ({ issueCounts, serviceNames, month: monthOf(now, timeZone) }))
    return (await writeTipsState(companyId, card.state)) ? card.tip : null
  } catch (err) {
    console.error("[flow-tips] carte ignorée", err)
    return null
  }
}

export type TipAnswerResult = { ok: true } | { ok: false; error: string }

/** Réponse sur l'astuce de la semaine EN COURS : l'identifiant vient de l'état de l'entreprise, jamais du navigateur. */
export async function answerWeekTip(companyId: number, pack: FlowTipsPack, answer: TipAnswer, timeZone: string | null | undefined, now = new Date()): Promise<TipAnswerResult> {
  const state = await readTipsState(companyId)
  if (!state) return { ok: false, error: pack.texts.unavailable }
  const tip = state.weekKey === weekKeyOf(now, timeZone) ? tipById(pack, state.weekTipId) : null
  if (!tip) return { ok: true }
  return (await writeTipsState(companyId, applyAnswer(state, tip, answer))) ? { ok: true } : { ok: false, error: pack.texts.unavailable }
}

export async function setTipsEnabled(companyId: number, pack: FlowTipsPack, enabled: boolean): Promise<TipAnswerResult> {
  const state = await readTipsState(companyId)
  if (!state) return { ok: false, error: pack.texts.unavailable }
  return (await writeTipsState(companyId, { ...state, enabled })) ? { ok: true } : { ok: false, error: pack.texts.unavailable }
}

/** `ready` faux : table absente (interrupteur « Bientôt disponible »). */
export async function tipsSetting(companyId: number): Promise<{ ready: boolean; enabled: boolean }> {
  const state = await readTipsState(companyId).catch(() => null)
  return state ? { ready: true, enabled: state.enabled } : { ready: false, enabled: true }
}

/** « Mes astuces gardées » (vide si la table manque). */
export async function keptTips(companyId: number, pack: FlowTipsPack): Promise<FlowTip[]> {
  const state = await readTipsState(companyId).catch(() => null)
  return (state?.kept ?? []).flatMap((id) => {
    const t = tipById(pack, id)
    return t ? [t] : []
  })
}

/**
 * Au bon moment : une seule astuce pour le premier souci qui en a une, marquée vue.
 * `ready: false` : mémoire indisponible (migration absente ou erreur) → l'appelant garde
 * son comportement d'avant ; interrupteur coupé → `tip` null.
 */
export async function takeMomentTip(companyId: number, pack: FlowTipsPack, keys: string[]): Promise<{ ready: boolean; tip: FlowTip | null }> {
  try {
    const state = await readTipsState(companyId)
    if (!state) return { ready: false, tip: null }
    const tip = momentTip(pack, state, keys)
    if (!tip) return { ready: true, tip: null }
    return (await writeTipsState(companyId, markSeen(state, tip))) ? { ready: true, tip } : { ready: false, tip: null }
  } catch (err) {
    console.error("[flow-tips] astuce ignorée", err)
    return { ready: false, tip: null }
  }
}

/** Le supplément proposé existe-t-il déjà dans les prestations de l'entreprise ? */
export async function surchargeAlreadyListed(companyId: number, pack: FlowTipsPack, issues: string[]): Promise<boolean> {
  try {
    return surchargeExists(pack, issues, await serviceNamesOf(companyId))
  } catch {
    return false
  }
}
