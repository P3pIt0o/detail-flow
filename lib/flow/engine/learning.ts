/**
 * L153 — apprentissage commun (sorti de L152). Fichier PUR : compare les résultats RÉELS selon le moment
 * d'envoi ; rien n'est conclu sous le seuil.
 */
import { localHourInTz } from "@/lib/flow/automation/rules"

/** Rien n'est conclu avant ce nombre d'envois (seuil technique, pas un prix). */
export const LEARN_MIN_SENT = 10

export type Slot = "morning" | "afternoon" | "evening"
export const slotOf = (hour: number): Slot => (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening")
export const SLOT_START: Record<Slot, number> = { morning: 9, afternoon: 14, evening: 17 }
export const SLOT_END: Record<Slot, number> = { morning: 12, afternoon: 17, evening: 19 }
export const SLOT_PHRASE: Record<Slot, string> = { morning: "le matin", afternoon: "l'après-midi", evening: "en fin de journée" }

/** Meilleur groupe par taux de réussite ; null sans 2 groupes à comparer, sans réussite ou à égalité. */
export function best<K extends string>(rows: Array<{ key: K; booked: boolean }>): K | null {
  const stats = new Map<K, { sent: number; booked: number }>()
  for (const r of rows) {
    const s = stats.get(r.key) ?? { sent: 0, booked: 0 }
    s.sent++
    if (r.booked) s.booked++
    stats.set(r.key, s)
  }
  if (stats.size < 2) return null
  let top: { key: K; rate: number } | null = null
  let tie = false
  for (const [key, s] of stats) {
    if (s.booked === 0) continue
    const rate = s.booked / s.sent
    if (!top || rate > top.rate) {
      top = { key, rate }
      tie = false
    } else if (rate === top.rate) tie = true
  }
  return top && !tie ? top.key : null
}

export type SendOutcome = { sentAt: Date; ok: boolean }

export function learnSlot(rows: SendOutcome[], tz: string): Slot | null {
  if (rows.length < LEARN_MIN_SENT || !rows.some((r) => r.ok)) return null
  return best(rows.map((r) => ({ key: slotOf(localHourInTz(r.sentAt, tz)), booked: r.ok })))
}

/** Envoi automatique permis à cette heure, selon ce qui a le mieux marché. */
export const slotOpen = (slot: Slot | null, hour: number) => !slot || (hour >= SLOT_START[slot] && hour < SLOT_END[slot])

/** `auto` : Flow envoie seul. Sinon on constate, sans rien promettre. */
export function learnedSentence(slot: Slot | null, auto: boolean): string | null {
  if (!slot) return null
  const why = `les messages envoyés ${SLOT_PHRASE[slot]} ont le plus de résultats.`
  return auto ? `Prochaine fois, j'écris ${SLOT_PHRASE[slot]} : ${why}` : why.charAt(0).toUpperCase() + why.slice(1)
}
