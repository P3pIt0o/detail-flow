/**
 * L141 — Bilans de Flow : règles PURES (aucun mot métier, aucune base).
 * Chaque constat naît des chiffres du tenant ; sans chiffre suffisant, rien.
 * Montants en centimes entiers, durées en minutes.
 */

export const BILAN_KEYS = ["prices", "booking_page", "reviews", "agenda", "followups"] as const
export type BilanKey = (typeof BILAN_KEYS)[number]
export const isBilanKey = (v: unknown): v is BilanKey => (BILAN_KEYS as readonly unknown[]).includes(v)

export const MAX_FINDINGS = 3
export const MIN_VISITS = 3
export const ANSWER_MEMORY_DAYS = 30
export const PRICE_WINDOW_DAYS = 180
export const SIMULATION_DAYS = 30
export const AGENDA_WEEKS = 4
export const DEMAND_WEEKS = 3
const DURATION_GAP_MIN = 15
const RATE_GAP = 0.15
const DEMAND_RAISE = 0.05

const DAY_MS = 86_400_000
const ymdShift = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay()
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
const toEuro = (cents: number) => Math.round(cents / 100) * 100

/* ------------------------------ Mémoire ------------------------------ */

export type BilanState = {
  muted: BilanKey[]
  answers: Record<string, { answer: "accepted" | "refused"; at: string }>
  seen: Partial<Record<BilanKey, string>>
}

export const defaultBilanState = (): BilanState => ({ muted: [], answers: {}, seen: {} })

const within = (iso: string | undefined, days: number, now: Date) => Boolean(iso) && now.getTime() - Date.parse(iso!) < days * DAY_MS

/** Un constat accepté ou refusé n'est pas reproposé avant 30 jours. */
export const isAnswered = (s: BilanState, key: string, now: Date) => within(s.answers[key]?.at, ANSWER_MEMORY_DAYS, now)

export const seenRecently = (s: BilanState, bilan: BilanKey, now: Date) => within(s.seen[bilan], bilan === "prices" ? 30 : 7, now)

/** Un seul bilan proposé à la fois : le premier non coupé, avec un constat, pas vu récemment. */
export function pickBilan(s: BilanState, counts: Record<BilanKey, number>, now: Date): BilanKey | null {
  return BILAN_KEYS.find((k) => !s.muted.includes(k) && counts[k] > 0 && !seenRecently(s, k, now)) ?? null
}

/* ------------------------------ Grille ------------------------------ */

export type PriceService = {
  id: number
  name: string
  visible: boolean
  basePriceCents: number
  durationMin: number
  tariffs: Array<{ vehicleTypeId: number; name: string; priceCents: number; durationMin: number }>
}

export type ChangeField = "price" | "duration"
export type ChangeScope = "all" | number
export type GridValues = { base: number | null; tariffs: Array<{ vehicleTypeId: number; value: number }> }

const priceOf = (s: PriceService, vt: number | null) => s.tariffs.find((t) => t.vehicleTypeId === vt)?.priceCents ?? s.basePriceCents
const durationOf = (s: PriceService, vt: number | null) => s.tariffs.find((t) => t.vehicleTypeId === vt)?.durationMin ?? s.durationMin

/**
 * Valeurs avant / après pour la portée choisie : même écart partout, une valeur à 0
 * (non renseignée) reste à 0. `null` si rien à changer (gabarit sans tarif).
 */
export function buildChange(s: PriceService, field: ChangeField, delta: number, scope: ChangeScope): { before: GridValues; after: GridValues } | null {
  const base = field === "price" ? s.basePriceCents : s.durationMin
  const rows = s.tariffs
    .filter((t) => scope === "all" || t.vehicleTypeId === scope)
    .map((t) => ({ vehicleTypeId: t.vehicleTypeId, value: field === "price" ? t.priceCents : t.durationMin }))
    .filter((t) => t.value > 0)
  const useBase = scope === "all" && base > 0
  if (!useBase && rows.length === 0) return null
  return {
    before: { base: useBase ? base : null, tariffs: rows },
    after: { base: useBase ? base + delta : null, tariffs: rows.map((t) => ({ ...t, value: t.value + delta })) },
  }
}

/** Empreinte de ce que le pro a vu (grille et écart proposé) : toute différence fait refuser. */
export function fingerprint(s: PriceService, field: ChangeField, delta: number): string {
  const v = (price: number, duration: number) => (field === "price" ? price : duration)
  const rows = [...s.tariffs].sort((a, b) => a.vehicleTypeId - b.vehicleTypeId).map((t) => `${t.vehicleTypeId}=${v(t.priceCents, t.durationMin)}`)
  return [`${field}+${delta}`, v(s.basePriceCents, s.durationMin), ...rows].join("|")
}

/* ------------------------------ Mes prix ------------------------------ */

export type PriceVisit = {
  bookingId: number
  date: string
  /** Minutes réellement passées, si notées au débrief. */
  realMin: number | null
  /** Débrief avec un souci qui justifie un supplément. */
  surchargeIssue: boolean
  lines: Array<{ serviceId: number | null; vehicleTypeId: number | null; optionsCents: number; optionsMin: number }>
}

export type PriceData = {
  today: string
  services: PriceService[]
  /** Prestations terminées des 180 derniers jours, hors démonstration. */
  visits: PriceVisit[]
  openWeekdays: number[]
  /** Dates avec au moins une réservation (4 dernières semaines au moins). */
  bookedDates: string[]
  /** Comparaisons anonymes disponibles (médiane déjà masquée sous 5 entreprises). */
  region: Array<{ typeKey: string; serviceName: string; mineCents: number; medianCents: number }>
}

type FindingBase = {
  key: string
  /** Gain simulé sur 30 jours (null : pas de montant). */
  gainCents: number | null
  change: { field: ChangeField; delta: number } | null
  href: string | null
}

export type PriceFinding = FindingBase &
  (
    | { kind: "duration"; serviceId: number; serviceName: string; count: number; planned: number; real: number }
    | { kind: "rate"; serviceId: number; serviceName: string; count: number; rateCents: number; otherRateCents: number }
    | { kind: "demand"; serviceId: number; serviceName: string; weeks: number }
    | { kind: "region"; serviceName: string; mineCents: number; medianCents: number }
    | { kind: "option"; count: number }
  )

/** Supplément appliqué à chaque ligne des visites terminées des 30 derniers jours. */
export function simulateGainCents(visits: PriceVisit[], serviceId: number, delta: number, scope: ChangeScope, today: string): number {
  const since = ymdShift(today, -SIMULATION_DAYS)
  let n = 0
  for (const v of visits) {
    if (v.date <= since || v.date > today) continue
    n += v.lines.filter((l) => l.serviceId === serviceId && (scope === "all" || l.vehicleTypeId === scope)).length
  }
  return n * delta
}

/** Visites mesurées d'une prestation : une seule ligne (sinon le temps ne se répartit pas). */
function measured(d: PriceData, s: PriceService) {
  return d.visits.flatMap((v) => {
    const [l] = v.lines
    return v.lines.length === 1 && v.realMin != null && l.serviceId === s.id ? [{ line: l, real: v.realMin }] : []
  })
}

function durationFindings(d: PriceData): PriceFinding[] {
  return d.services.flatMap((s): PriceFinding[] => {
    const m = measured(d, s)
    if (m.length < MIN_VISITS) return []
    const planned = mean(m.map((x) => durationOf(s, x.line.vehicleTypeId) + x.line.optionsMin))
    const real = mean(m.map((x) => x.real))
    if (real - planned < DURATION_GAP_MIN) return []
    const delta = Math.round((real - planned) / 5) * 5
    return [
      {
        kind: "duration",
        key: `duration:${s.id}`,
        serviceId: s.id,
        serviceName: s.name,
        count: m.length,
        planned: Math.round(planned),
        real: Math.round(real),
        gainCents: null,
        change: { field: "duration", delta },
        href: null,
      },
    ]
  })
}

function rateFindings(d: PriceData): PriceFinding[] {
  const rates = d.services.flatMap((s) => {
    const m = measured(d, s)
    if (m.length < MIN_VISITS) return []
    // Prix de la grille actuelle : une hausse déjà faite ne revient pas.
    const cents = m.reduce((a, x) => a + priceOf(s, x.line.vehicleTypeId) + x.line.optionsCents, 0)
    const minutes = m.reduce((a, x) => a + x.real, 0)
    return [{ s, count: m.length, rate: (cents / minutes) * 60, hours: minutes / m.length / 60 }]
  })
  return rates.flatMap((r): PriceFinding[] => {
    const others = rates.filter((o) => o.s.id !== r.s.id)
    if (others.length === 0) return []
    const other = mean(others.map((o) => o.rate))
    if (r.rate > other * (1 - RATE_GAP)) return []
    const delta = toEuro((other - r.rate) * r.hours)
    if (delta <= 0) return []
    return [
      {
        kind: "rate",
        key: `rate:${r.s.id}`,
        serviceId: r.s.id,
        serviceName: r.s.name,
        count: r.count,
        rateCents: Math.round(r.rate),
        otherRateCents: Math.round(other),
        gainCents: simulateGainCents(d.visits, r.s.id, delta, "all", d.today),
        change: { field: "price", delta },
        href: null,
      },
    ]
  })
}

/** Sur les 3 dernières semaines complètes : chaque jour ouvert réservé, la prestation chaque semaine. */
function demandFindings(d: PriceData): PriceFinding[] {
  const monday = ymdShift(d.today, -((weekdayOf(d.today) + 6) % 7))
  const open = new Set(d.openWeekdays)
  if (open.size === 0) return []
  const booked = new Set(d.bookedDates)
  const weeks = Array.from({ length: DEMAND_WEEKS }, (_, w) => Array.from({ length: 7 }, (_, i) => ymdShift(monday, -7 * (w + 1) + i)))
  if (!weeks.every((days) => days.every((day) => !open.has(weekdayOf(day)) || booked.has(day)))) return []
  return d.services.flatMap((s): PriceFinding[] => {
    const everyWeek = weeks.every((days) => d.visits.some((v) => days.includes(v.date) && v.lines.some((l) => l.serviceId === s.id)))
    if (!everyWeek) return []
    const reference = s.basePriceCents > 0 ? s.basePriceCents : Math.min(...s.tariffs.map((t) => t.priceCents).filter((c) => c > 0))
    const delta = Number.isFinite(reference) ? toEuro(reference * DEMAND_RAISE) : 0
    if (delta <= 0) return []
    return [
      {
        kind: "demand",
        key: `demand:${s.id}`,
        serviceId: s.id,
        serviceName: s.name,
        weeks: DEMAND_WEEKS,
        gainCents: simulateGainCents(d.visits, s.id, delta, "all", d.today),
        change: { field: "price", delta },
        href: null,
      },
    ]
  })
}

function otherPriceFindings(d: PriceData): PriceFinding[] {
  const region = d.region
    .filter((r) => r.mineCents !== r.medianCents)
    .map((r): PriceFinding => ({ kind: "region", key: `region:${r.typeKey}`, serviceName: r.serviceName, mineCents: r.mineCents, medianCents: r.medianCents, gainCents: null, change: null, href: "/admin/prestations" }))
  const dirty = d.visits.filter((v) => v.surchargeIssue && v.lines.every((l) => l.optionsCents === 0 && l.optionsMin === 0)).length
  const option: PriceFinding[] =
    dirty >= MIN_VISITS ? [{ kind: "option", key: "option", count: dirty, gainCents: null, change: null, href: "/admin/prestations" }] : []
  return [...option, ...region]
}

export type PriceReport = { findings: PriceFinding[]; enough: boolean }

/** Au plus 3 constats, du plus rentable au moins rentable (sans montant : ensuite). */
export function priceReport(d: PriceData, state: BilanState, now: Date): PriceReport {
  const shown: PriceData = { ...d, services: d.services.filter((s) => s.visible) }
  const rate = rateFindings(shown)
  const raised = new Set(rate.map((f) => (f.kind === "rate" ? f.serviceId : 0)))
  // Jamais deux hausses pour la même prestation.
  const demand = demandFindings(shown).filter((f) => f.kind === "demand" && !raised.has(f.serviceId))
  const findings = [...rate, ...demand, ...durationFindings(shown), ...otherPriceFindings(shown)]
    .filter((f) => !isAnswered(state, f.key, now))
    .sort((a, b) => (b.gainCents ?? -1) - (a.gainCents ?? -1))
    .slice(0, MAX_FINDINGS)
  return { findings, enough: shown.services.some((s) => measured(shown, s).length >= MIN_VISITS) }
}

/* ------------------------------ Autres bilans ------------------------------ */

export type SimpleFinding = {
  key: "photos" | "description" | "price" | "deposit" | "reviews" | "agenda" | "followups"
  count: number
  /** Jour de semaine (0 = dimanche) pour l'agenda. */
  weekday?: number
  href: string
}

export function bookingPageFindings(input: {
  services: Array<{ name: string; visible: boolean; hasImage: boolean; hasDescription: boolean; hasPrice: boolean }>
  depositType: string | null
}): SimpleFinding[] {
  const shown = input.services.filter((s) => s.visible)
  if (shown.length === 0) return []
  const count = (missing: (s: (typeof shown)[number]) => boolean) => shown.filter(missing).length
  const all: SimpleFinding[] = [
    { key: "photos", count: count((s) => !s.hasImage), href: "/admin/prestations" },
    { key: "description", count: count((s) => !s.hasDescription), href: "/admin/prestations" },
    { key: "price", count: count((s) => !s.hasPrice), href: "/admin/prestations" },
    { key: "deposit", count: !input.depositType || input.depositType === "none" ? 1 : 0, href: "/admin/parametres?tab=deposit" },
  ]
  return all.filter((f) => f.count > 0).slice(0, MAX_FINDINGS)
}

export const reviewFindings = (n: number): SimpleFinding[] => (n > 0 ? [{ key: "reviews", count: n, href: "/admin/reservations" }] : [])

export const followupFindings = (n: number): SimpleFinding[] => (n > 0 ? [{ key: "followups", count: n, href: "/admin/clients" }] : [])

/** Jours ouverts sans aucune réservation sur les 4 dernières semaines (agenda totalement vide : rien). */
export function agendaFindings(today: string, openWeekdays: number[], bookedDates: string[]): SimpleFinding[] {
  const since = ymdShift(today, -7 * AGENDA_WEEKS)
  const recent = bookedDates.filter((d) => d >= since && d < today)
  if (recent.length === 0) return []
  const used = new Set(recent.map(weekdayOf))
  return [...new Set(openWeekdays)]
    .filter((w) => !used.has(w))
    .sort((a, b) => a - b)
    .slice(0, MAX_FINDINGS)
    .map((weekday) => ({ key: "agenda", count: AGENDA_WEEKS, weekday, href: "/admin/offres" }))
}

export type Encouragement = { kind: "returning"; returning: number; clients: number } | { kind: "completed"; completed: number } | null

export function encouragement(i: { clients: number; returning: number; completed: number }): Encouragement {
  if (i.clients >= 5 && i.returning > 0) return { kind: "returning", returning: i.returning, clients: i.clients }
  return i.completed > 0 ? { kind: "completed", completed: i.completed } : null
}
