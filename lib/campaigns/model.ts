/**
 * L100 — Campagnes pub : logique PURE (aucun accès base, aucun import serveur).
 *
 * Argent en centimes entiers. Aucune marge supposée : le pro la saisit (D3).
 * Aucun montant de budget proposé (D8). Seuil de clics D2 : constante modifiable.
 */

/** D2 — seuil INTERNE « peu / beaucoup de clics » sur une semaine : jamais affiché au pro (décision du 30/11), à modifier ici seulement. */
export const CAMPAIGN_CLICK_THRESHOLD = 30
/** Nombre de photos à choisir (D9). */
export const CAMPAIGN_PHOTO_COUNT = 3
/** Plafond de saisie d'un montant (garde-fou contre une faute de frappe : 100 000 €). */
export const CAMPAIGN_MAX_MONEY_CENTS = 10_000_000
export const CAMPAIGN_MAX_RADIUS_KM = 300
export const CAMPAIGN_MAX_TEXT = 600
export const CAMPAIGN_MAX_ZONE_TEXT = 300
/** Durée d'une « semaine » de mesure, à partir du jour de lancement (D4). */
export const CAMPAIGN_WEEK_DAYS = 7

/** Paramètres du lien suivi (D6). */
export const CAMPAIGN_UTM = { source: "meta", medium: "paid" } as const

/* --------------------------------- Argent --------------------------------- */

/**
 * Convertit une saisie en euros (« 45 », « 45,50 », « 45.5 ») en centimes entiers.
 * Refuse : vide, négatif, plus de 2 décimales, non numérique, au-delà du plafond.
 */
export function parseEurosToCents(input: unknown): number | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null
    input = String(input)
  }
  if (typeof input !== "string") return null
  const s = input.trim().replace(/\s|€/g, "").replace(",", ".")
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null
  const [whole, dec = ""] = s.split(".")
  const cents = Number(whole) * 100 + Number(dec.padEnd(2, "0"))
  if (!Number.isSafeInteger(cents) || cents > CAMPAIGN_MAX_MONEY_CENTS) return null
  return cents
}

/** Vrai si la valeur est un montant en centimes acceptable (entier, ≥ 0, plafonné). */
export function isValidCents(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= CAMPAIGN_MAX_MONEY_CENTS
}

/** « 79 € » ou « 23,33 € ». */
export function formatEuros(cents: number): string {
  const euros = Math.floor(cents / 100)
  const rest = cents % 100
  const whole = euros.toLocaleString("fr-FR").replace(/ | /g, " ")
  return rest === 0 ? `${whole} €` : `${whole},${String(rest).padStart(2, "0")} €`
}

/* ---------------------------------- Code ---------------------------------- */

const CODE_RE = /^df-[a-z0-9]{6,12}$/

export function isCampaignCode(v: unknown): v is string {
  return typeof v === "string" && CODE_RE.test(v)
}

/** Lit un code de campagne reçu du navigateur ; tout ce qui n'a pas la forme attendue est ignoré. */
export function readCampaignCode(v: unknown): string | null {
  if (typeof v !== "string") return null
  const s = v.trim().toLowerCase()
  return isCampaignCode(s) ? s : null
}

/** Code aléatoire « df-xxxxxxxx » (8 caractères a-z0-9). `bytes` : 8 octets aléatoires. */
export function campaignCodeFromBytes(bytes: Uint8Array): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  let out = ""
  for (let i = 0; i < 8; i++) out += alphabet[(bytes[i] ?? 0) % alphabet.length]
  return `df-${out}`
}

/** Lien suivi : page de réservation + utm (fonctionne avec ou sans `?tenant=`). */
export function campaignLink(reservationUrl: string, code: string): string {
  const sep = reservationUrl.includes("?") ? "&" : "?"
  return `${reservationUrl}${sep}utm_source=${CAMPAIGN_UTM.source}&utm_medium=${CAMPAIGN_UTM.medium}&utm_campaign=${encodeURIComponent(code)}`
}

/* ---------------------------------- Zone ---------------------------------- */

export type CampaignZone =
  | { mode: "radius"; radiusKm: number; center: string }
  | { mode: "communes"; communes: string }

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const s = v.replace(/\s+/g, " ").trim()
  return s.length > 0 && s.length <= max ? s : null
}

export function parseZone(input: { mode?: unknown; radiusKm?: unknown; center?: unknown; communes?: unknown }): CampaignZone | null {
  if (input.mode === "radius") {
    const km = typeof input.radiusKm === "string" ? Number(input.radiusKm) : input.radiusKm
    const center = cleanText(input.center, 80)
    if (typeof km !== "number" || !Number.isInteger(km) || km < 1 || km > CAMPAIGN_MAX_RADIUS_KM || !center) return null
    return { mode: "radius", radiusKm: km, center }
  }
  if (input.mode === "communes") {
    const communes = cleanText(input.communes, CAMPAIGN_MAX_ZONE_TEXT)
    return communes ? { mode: "communes", communes } : null
  }
  return null
}

/** « de Lyon » / « d'Annecy » (élision devant une voyelle ou un h). */
function deCity(city: string): string {
  if (/^le /i.test(city)) return `du ${city.slice(3)}`
  if (/^les /i.test(city)) return `des ${city.slice(4)}`
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(city) ? `d'${city}` : `de ${city}`
}

export function zoneLabel(zone: CampaignZone): string {
  return zone.mode === "radius" ? `${zone.radiusKm} km autour ${deCity(zone.center)}` : zone.communes
}

/** Libellé court pour le titre d'une campagne (« Lavage Premium · 10 km »). */
export function campaignTitle(serviceName: string, zone: CampaignZone): string {
  return zone.mode === "radius" ? `${serviceName} · ${zone.radiusKm} km` : `${serviceName} · ${zone.communes}`
}

/* ---------------------------------- Texte --------------------------------- */

/** Les 3 modèles « ce que vous faites, où, et l'action » (aperçu validé). */
export function adTextTemplates(p: { serviceName: string; fromPriceCents: number; zone: CampaignZone }): string[] {
  const price = formatEuros(p.fromPriceCents)
  const where = zoneLabel(p.zone)
  const at = `à ${where}`
  return [
    `${p.serviceName} ${at}, dès ${price}. Réservez votre créneau en ligne.`,
    `Votre voiture mérite mieux. ${p.serviceName} ${at}, dès ${price}. Choisissez votre date.`,
    `Vous êtes ${at} ? ${p.serviceName} dès ${price}. Réservez en ligne.`,
  ]
}

/**
 * Texte affiché à l'écran 4. Un texte choisi ou modifié n'est gardé que pour la
 * prestation et la zone (`basis`) avec lesquelles il a été écrit.
 */
export function chosenAdText(saved: { basis: string; text: string } | null, basis: string, fallback: string): string {
  return saved && saved.basis === basis ? saved.text : fallback
}

export function cleanAdText(v: unknown): string | null {
  if (typeof v !== "string") return null
  const s = v.trim()
  return s.length > 0 && s.length <= CAMPAIGN_MAX_TEXT ? s : null
}

/** Couleur de la page (accentPrimary) si c'est un hexadécimal sûr, sinon la couleur par défaut. */
export function safeAccent(v: string | null | undefined): string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : "#0b5cff"
}

/* --------------------------------- Semaines ------------------------------- */

function ymdToUtc(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

export function addDays(ymd: string, days: number): string {
  return new Date(ymdToUtc(ymd) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Semaine n (1, 2, …) d'une campagne lancée le `launchYmd`. 0 = avant le lancement. */
export function weekIndexOf(launchYmd: string, ymd: string): number {
  const diff = Math.round((ymdToUtc(ymd) - ymdToUtc(launchYmd)) / 86_400_000)
  if (diff < 0) return 0
  return Math.floor(diff / CAMPAIGN_WEEK_DAYS) + 1
}

export function weekRange(launchYmd: string, week: number): { start: string; end: string } {
  const start = addDays(launchYmd, (week - 1) * CAMPAIGN_WEEK_DAYS)
  return { start, end: addDays(start, CAMPAIGN_WEEK_DAYS - 1) }
}

/** « 19/01 ». */
export function shortDate(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
}

/* --------------------------------- Mesure --------------------------------- */

/** D5 — une réservation compte si elle n'est ni annulée ni en attente d'acompte. */
export function countsAsCampaignBooking(status: string): boolean {
  return status !== "cancelled" && status !== "pending_deposit"
}

/** Coût d'une réservation (centimes arrondis) ; null sans budget ou sans réservation. */
export function costPerBookingCents(spendCents: number | null, bookings: number): number | null {
  if (spendCents == null || bookings <= 0) return null
  return Math.round(spendCents / bookings)
}

export type WeekStats = { spendCents: number | null; clicks: number; bookings: number }

export type AdviceKind = "wait" | "ask_budget" | "change_visual" | "review_page" | "continue" | "increase" | "cut"

/** Coût strictement sous la marge (comparaison exacte, sans arrondi). */
function strictlyUnderMargin(w: WeekStats, marginCents: number): boolean {
  return w.spendCents != null && w.bookings > 0 && w.spendCents < marginCents * w.bookings
}

/**
 * D4 — conseil de la semaine.
 *  - budget non saisi → le demander ;
 *  - 0 réservation : moins de 30 clics → le visuel ; 30 ou plus → la page ;
 *  - coût > marge → couper et changer une seule chose ;
 *  - coût strictement sous la marge cette semaine ET la précédente → augmenter par paliers ;
 *  - sinon (coût ≤ marge) → continuer.
 */
export function campaignAdvice(current: WeekStats, previous: WeekStats | null, marginCents: number): { kind: AdviceKind; text: string } {
  const margin = formatEuros(marginCents)
  if (current.spendCents == null) {
    return { kind: "ask_budget", text: "Saisissez le budget dépensé pour obtenir le conseil." }
  }
  if (current.bookings === 0) {
    return current.clicks < CAMPAIGN_CLICK_THRESHOLD
      ? { kind: "change_visual", text: "Peu de clics, aucune réservation : changez le visuel." }
      : {
          kind: "review_page",
          text: "Beaucoup de clics, aucune réservation : revoyez votre page de réservation.",
        }
  }
  if (current.spendCents > marginCents * current.bookings) {
    return { kind: "cut", text: `Votre coût dépasse votre marge (${margin}) : coupez la campagne et changez une seule chose.` }
  }
  if (strictlyUnderMargin(current, marginCents) && previous && strictlyUnderMargin(previous, marginCents)) {
    return {
      kind: "increase",
      text: `Votre coût est sous votre marge (${margin}) deux semaines de suite : augmentez le budget par paliers.`,
    }
  }
  const position = strictlyUnderMargin(current, marginCents) ? "est sous" : "ne dépasse pas"
  return { kind: "continue", text: `Votre coût ${position} votre marge (${margin}) : continuez encore une semaine.` }
}

export type CampaignWeek = WeekStats & { week: number; start: string; end: string; costCents: number | null }

/**
 * Regroupe les mesures brutes par semaine (1 → semaine en cours).
 * `days` : clics par jour et budget porté par le 1er jour de semaine ;
 * `bookingDays` : jour local de création de chaque réservation qui compte.
 */
export function buildCampaignWeeks(input: {
  launchYmd: string
  todayYmd: string
  days: { day: string; clicks: number; weekSpendCents: number | null }[]
  bookingDays: string[]
}): CampaignWeek[] {
  const current = Math.max(1, weekIndexOf(input.launchYmd, input.todayYmd))
  const weeks: CampaignWeek[] = []
  for (let w = 1; w <= current; w++) {
    const { start, end } = weekRange(input.launchYmd, w)
    weeks.push({ week: w, start, end, clicks: 0, bookings: 0, spendCents: null, costCents: null })
  }
  for (const d of input.days) {
    const w = weekIndexOf(input.launchYmd, d.day)
    if (w < 1 || w > current) continue
    const target = weeks[w - 1]
    target.clicks += d.clicks
    if (d.day === target.start && d.weekSpendCents != null) target.spendCents = d.weekSpendCents
  }
  for (const day of input.bookingDays) {
    const w = weekIndexOf(input.launchYmd, day)
    if (w >= 1 && w <= current) weeks[w - 1].bookings += 1
  }
  for (const w of weeks) w.costCents = costPerBookingCents(w.spendCents, w.bookings)
  return weeks
}

/**
 * Conseil à afficher : jamais sur la semaine en cours (mesure partielle), toujours sur la
 * dernière semaine TERMINÉE (et la précédente pour « deux semaines de suite »).
 * Programme pub : ne pas juger avant une semaine complète de mesure.
 * `weeks` : sortie de `buildCampaignWeeks` (la dernière est la semaine en cours).
 */
export function weeklyAdvice(
  weeks: CampaignWeek[],
  marginCents: number,
): { kind: AdviceKind; text: string; week: number | null } {
  const ongoing = weeks[weeks.length - 1]
  if (weeks.length < 2) {
    const available = ongoing ? shortDate(addDays(ongoing.end, 1)) : ""
    return { kind: "wait", text: `Conseil disponible le ${available}, après une semaine complète de mesure.`, week: null }
  }
  const last = weeks[weeks.length - 2]
  const before = weeks.length > 2 ? weeks[weeks.length - 3] : null
  const advice = campaignAdvice(last, before, marginCents)
  // La semaine jugée est nommée : les compteurs affichés au-dessus sont ceux de la semaine en cours.
  return { kind: advice.kind, text: `Semaine ${last.week} : ${advice.text}`, week: last.week }
}

/**
 * Semaine visée par le champ budget principal : la dernière semaine TERMINÉE tant que son
 * budget manque (c'est celui que le conseil réclame), sinon la semaine en cours.
 */
export function spendTargetWeek(weeks: CampaignWeek[]): CampaignWeek {
  const ongoing = weeks[weeks.length - 1]
  const last = weeks[weeks.length - 2]
  return last && last.spendCents == null ? last : ongoing
}

/* ------------------------------ Réglages Meta ----------------------------- */

/** D8 — réglages recommandés affichés dans le guide (aucun montant proposé). */
export const META_SETTINGS = {
  objective: "Trafic",
  placements: "Fil (4:5), Stories et Reels (9:16)",
} as const

/** D9 — formats des visuels générés (pixels). */
export const VISUAL_FORMATS = [
  { id: "feed", label: "4:5", width: 1080, height: 1350 },
  { id: "story", label: "9:16", width: 1080, height: 1920 },
] as const
