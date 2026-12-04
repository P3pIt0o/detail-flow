/**
 * L142 — calculs purs de la consommation réelle des produits (aucun mot du métier ici :
 * textes, conseils et banque de produits viennent du pack). Volumes en ml de produit
 * tel qu'acheté (« pur »), montants en centimes entiers.
 */

export const WINDOW_DAYS = 21
export const MIN_PURCHASES = 2
export const MIN_JOBS = 5
/** Alerte au-dessus de ce pourcentage d'écart (strict : 25 % pile ne déclenche rien). */
export const GAP_THRESHOLD_PCT = 25
/** Une alerte reste visible dans le point du jour pendant ce nombre de jours. */
export const ALERT_VISIBLE_DAYS = 3

export type PurchaseLine = { date: string; ml: number }

/** Clé d'un produit : même nom, casse et espaces ignorés. */
export function productKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase()
}

/** « 1:10 », « 1/10 » ou « 10 » → 10 ; autre texte (« voir l'étiquette ») → null. */
export function parseDilutionParts(text: string | null | undefined): number | null {
  const m = /^\s*(?:1\s*[:/]\s*)?(\d{1,5})\s*$/.exec(text ?? "")
  const n = m ? Number.parseInt(m[1], 10) : 0
  return n > 0 ? n : null
}

/** Premier jour (AAAA-MM-JJ, UTC) de la fenêtre glissante. */
export function windowStart(now: Date): string {
  return new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Consommation réelle par prestation (ml purs) : tout ce qui a été acheté dans la fenêtre
 * sauf le dernier achat (encore en cours), divisé par les prestations décomptées entre le
 * premier et le dernier achat. Aucun calcul sous 2 achats ou 5 prestations.
 */
export function realPureMlPerJob(purchases: PurchaseLine[], jobsBetween: number): number | null {
  if (purchases.length < MIN_PURCHASES || !(jobsBetween >= MIN_JOBS)) return null
  const sorted = [...purchases].sort((a, b) => a.date.localeCompare(b.date))
  const bought = sorted.slice(0, -1).reduce((sum, p) => sum + Math.max(0, p.ml), 0)
  return bought > 0 ? bought / jobsBetween : null
}

/**
 * Dose conseillée en ml purs par prestation. La dose est exprimée en ml dilués ; on la ramène
 * au pur avec la dilution du fabricant si elle est connue, sinon avec celle du detailer.
 */
export function advisedPureMlPerJob(o: {
  doseMl: number | null
  isConcentrate: boolean
  usedParts: number | null
  advisedParts: number | null
}): number | null {
  if (!o.doseMl || !(o.doseMl > 0)) return null
  const parts = o.isConcentrate ? (o.advisedParts ?? o.usedParts) : null
  return o.doseMl / (parts && parts > 0 ? 1 + parts : 1)
}

/** Écart en % de la consommation réelle par rapport à la dose conseillée. */
export function gapPct(real: number, advised: number): number {
  return advised > 0 ? (real / advised - 1) * 100 : 0
}

export function isOverThreshold(gap: number): boolean {
  return gap > GAP_THRESHOLD_PCT + 1e-9
}

/** Économie estimée par mois, en centimes (prix d'achat réel du dernier achat). */
export function monthlySavingCents(o: { real: number; advised: number; jobsInWindow: number; priceCents: number; containerMl: number }): number {
  if (!(o.containerMl > 0) || !(o.real > o.advised)) return 0
  const ml = (o.real - o.advised) * o.jobsInWindow * (30 / WINDOW_DAYS)
  return Math.round((ml * Math.max(0, o.priceCents)) / o.containerMl)
}

/** Jours restants d'après le rythme des 21 derniers jours ; null sans rythme. */
export function daysLeft(remainingJobs: number, jobsInWindow: number): number | null {
  if (!(jobsInWindow >= MIN_JOBS)) return null // pas de rythme sous 5 prestations
  return Math.max(1, Math.round(remainingJobs / (jobsInWindow / WINDOW_DAYS)))
}
