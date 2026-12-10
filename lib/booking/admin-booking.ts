/**
 * L104 — Création d'un RDV par le professionnel (admin).
 *
 * Module PUR : toutes les lectures/écritures passent par `AdminBookingDeps`, construites par l'action
 * serveur avec le `companyId` de la session (`requireCompanyMember`). Le `companyId` n'est JAMAIS lu de la
 * saisie : `validateAdminBookingInput` ne recopie que les champs connus.
 *
 * Prix : même moteur que la réservation en ligne (`buildQuote`), sans code promo, sans offre automatique,
 * sans acompte (0), sans paiement en ligne. Horaires, congés, chevauchements, capacité et zone ne bloquent
 * jamais : ce sont des avertissements que le professionnel confirme (« Créer quand même »).
 */

import type { PublicLocation } from "@/lib/booking/location-shared"
import type { BookingSelection, Quote, TravelResult } from "@/lib/booking/types"
import { normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"
import { resolveLocationType, type LocationType } from "@/lib/booking/location-shared"

/** Même borne que la réservation en ligne (`MAX_BOOKING_LINES`). */
export const ADMIN_MAX_LINES = 30

/* ------------------------------- Saisie -------------------------------- */

export type AdminBookingLineInput = {
  /** Gabarit : obligatoire. */
  vehicleTypeId: number
  serviceId: number
  optionIds: number[]
  brand: string
  model: string
  plate: string | null
}

export type AdminBookingInput = {
  /** Fiche enregistrée, client connu par une réservation (sans fiche), ou nouvelle fiche. */
  client: { id: number } | { bookingId: number } | { name: string; phone: string; email: string | null }
  /** Choix atelier / chez le client (utile seulement si l'entreprise propose les deux). */
  locationType: LocationType
  lines: AdminBookingLineInput[]
  date: string
  startTime: string
  address: string
  notes: string | null
  sendEmail: boolean
  confirmWarnings: boolean
  /** Total et avertissements que le professionnel avait sous les yeux : comparés au calcul de la création. */
  expectedTotalCents: number | null
  confirmedWarnings: string[]
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null)
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

type Parsed = { ok: true; value: AdminBookingInput } | { ok: false; error: string }

/** Valide la saisie du navigateur. Toute autre clé (dont `companyId`) est ignorée. */
export function validateAdminBookingInput(raw: unknown): Parsed {
  const r = (raw ?? {}) as Record<string, unknown>
  const rc = (r.client ?? {}) as Record<string, unknown>

  let client: AdminBookingInput["client"]
  if (rc.id != null) {
    const id = posInt(rc.id)
    if (!id) return { ok: false, error: "Cette fiche client est introuvable : rechargez la page." }
    client = { id }
  } else if (rc.bookingId != null) {
    const bookingId = posInt(rc.bookingId)
    if (!bookingId) return { ok: false, error: "Ce client est introuvable : rechargez la page." }
    client = { bookingId }
  } else {
    const name = str(rc.name).slice(0, 120)
    const phone = str(rc.phone).slice(0, 40)
    const email = str(rc.email).toLowerCase().slice(0, 200)
    if (name.length < 2) return { ok: false, error: "Indiquez le nom du client." }
    if (!normalizePhone(phone)) return { ok: false, error: "Indiquez le téléphone du client." }
    if (email && !EMAIL_RE.test(email)) return { ok: false, error: "L'adresse e-mail n'est pas valide : corrigez-la ou laissez-la vide." }
    client = { name, phone, email: email || null }
  }

  const rawLines = Array.isArray(r.lines) ? r.lines : []
  if (!rawLines.length) return { ok: false, error: "Choisissez au moins un véhicule." }
  if (rawLines.length > ADMIN_MAX_LINES) return { ok: false, error: "Trop de véhicules dans un même RDV." }
  const lines: AdminBookingLineInput[] = []
  for (const l of rawLines as Record<string, unknown>[]) {
    const serviceId = posInt(l?.serviceId)
    if (!serviceId) return { ok: false, error: "Choisissez une prestation pour chaque véhicule." }
    const optionIds = [...new Set((Array.isArray(l.optionIds) ? l.optionIds : []).map(posInt))]
    if (optionIds.some((o) => o == null)) return { ok: false, error: "Une option choisie n'est plus disponible : rechargez la page." }
    const vehicleTypeId = posInt(l.vehicleTypeId)
    if (!vehicleTypeId) return { ok: false, error: "Choisissez le gabarit du véhicule." }
    const brand = str(l.brand).slice(0, 60)
    const model = str(l.model).slice(0, 60)
    if (!brand || !model) return { ok: false, error: "Indiquez la marque et le modèle du véhicule." }
    const plate = str(l.plate).slice(0, 20)
    lines.push({ serviceId, vehicleTypeId, optionIds: optionIds as number[], brand, model, plate: plate || null })
  }

  const date = str(r.date)
  if (!isValidIsoDate(date)) return { ok: false, error: "Date invalide : choisissez un jour dans le calendrier." }
  const startTime = str(r.startTime)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return { ok: false, error: "Heure invalide : choisissez une heure de début." }

  return {
    ok: true,
    value: {
      client,
      locationType: r.locationType === "workshop" ? "workshop" : "client",
      lines,
      date,
      startTime,
      address: str(r.address).slice(0, 300),
      notes: str(r.notes).slice(0, 1000) || null,
      sendEmail: r.sendEmail === true,
      confirmWarnings: r.confirmWarnings === true,
      expectedTotalCents: Number.isInteger(r.expectedTotalCents) ? (r.expectedTotalCents as number) : null,
      confirmedWarnings: Array.isArray(r.confirmedWarnings) ? r.confirmedWarnings.filter((w): w is string => typeof w === "string") : [],
    },
  }
}

/** AAAA-MM-JJ et date réelle (refuse 2026-02-30). */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/* ---------------------------- Avertissements ---------------------------- */

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

/** Prochaine demi-heure strictement après `now` ("HH:MM"), bornée à 23:30. */
export function nextRoundTime(now: string): string {
  return toTime(Math.min(Math.floor(toMin(now) / 30) * 30 + 30, 23 * 60 + 30))
}

export type ScheduleContext = {
  hours: { dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string }[]
  timeOff: { startDate: string; endDate: string; startTime: string | null; endTime: string | null }[]
  /** RDV bloquants du jour (même entreprise). */
  active: { startTime: string; endTime: string; customerName?: string }[]
  /** Véhicules déjà prévus ce jour-là. */
  bookedCount: number
  bufferMin: number
  maxPerDay: number
  /** Agenda du téléphone relié (même source que la réservation en ligne), en minutes. */
  external?: { fullDay: boolean; ranges: { start: number; end: number }[] }
  /** Jour courant (AAAA-MM-JJ). */
  today?: string
}

/** Mêmes règles que `getAvailability` / `createBookingAction`, en avertissements. */
export function scheduleWarnings(
  ctx: ScheduleContext,
  s: { date: string; startTime: string; durationMin: number; lineCount: number },
): string[] {
  const out: string[] = []
  const start = toMin(s.startTime)
  const end = start + s.durationMin
  const dow = new Date(`${s.date}T12:00:00Z`).getUTCDay()
  const day = ctx.hours.find((h) => h.dayOfWeek === dow)
  if (ctx.today && s.date < ctx.today) out.push("Cette date est déjà passée.")
  if (ctx.external && (ctx.external.fullDay || ctx.external.ranges.some((r) => start < r.end && end > r.start)))
    out.push("Votre agenda du téléphone est occupé sur ce créneau.")
  if (!day || !day.isOpen) out.push(`Votre agenda est fermé le ${DAYS[dow]}.`)
  else if (start < toMin(day.openTime) || end > toMin(day.closeTime))
    out.push(`Ce créneau est hors de vos horaires (${day.openTime.slice(0, 5)} – ${day.closeTime.slice(0, 5)}).`)

  for (const t of ctx.timeOff.filter((r) => s.date >= r.startDate && s.date <= r.endDate)) {
    if (!t.startTime || !t.endTime) out.push("Ce jour est marqué en congé ou indisponible.")
    else if (start < toMin(t.endTime) && end > toMin(t.startTime))
      out.push(`Ce créneau chevauche une indisponibilité (${t.startTime.slice(0, 5)} – ${t.endTime.slice(0, 5)}).`)
  }

  for (const b of ctx.active) {
    if (start < toMin(b.endTime) + ctx.bufferMin && end + ctx.bufferMin > toMin(b.startTime))
      out.push(`Ce créneau chevauche ${b.customerName ? `le RDV de ${b.customerName}` : "un autre RDV"} (${b.startTime} – ${b.endTime}).`)
  }

  if (ctx.bookedCount + s.lineCount > ctx.maxPerDay)
    out.push(`Cette journée compterait plus de ${ctx.maxPerDay} véhicules, votre maximum par jour.`)
  return out
}

/** Hors zone ou introuvable : RDV créé quand même, sans frais de déplacement. */
export function travelWarning(travel: TravelResult | null): string | null {
  if (!travel || travel.ok) return null
  return travel.error === "out_of_range"
    ? "Adresse hors de votre zone : aucun frais de déplacement ne sera compté."
    : "Adresse introuvable : aucun frais de déplacement ne sera compté."
}

/* ------------------------ « Réservable » (local) ------------------------ */

export const ON_QUOTE_MESSAGE = "Cette prestation est sur devis : fixez d'abord son tarif dans votre catalogue."

/** Prix « sur devis » : absent, invalide ou ≤ 0. */
export function isOnQuotePrice(cents: number): boolean {
  return !Number.isFinite(cents) || cents <= 0
}

/**
 * `buildQuote` ignore sans erreur une sélection dont la prestation, le gabarit ou une option est masqué ou
 * inconnu pour le tenant : on refuse alors la création au lieu d'enregistrer un panier amputé.
 */
export function checkBookableQuote(
  selections: { optionIds: number[] }[],
  quote: { lines: { priceCents: number; options: { priceCents: number }[] }[] },
): { ok: true } | { ok: false; error: string } {
  if (quote.lines.length !== selections.length) {
    return { ok: false, error: "Une prestation choisie n'est plus disponible. Rechargez la page puis recommencez." }
  }
  for (let i = 0; i < quote.lines.length; i++) {
    const line = quote.lines[i]
    if (line.options.length !== new Set(selections[i].optionIds).size) {
      return { ok: false, error: "Une option choisie n'est plus disponible. Rechargez la page puis recommencez." }
    }
    if (isOnQuotePrice(line.priceCents)) return { ok: false, error: ON_QUOTE_MESSAGE }
  }
  return { ok: true }
}

/* ----------------------------- Dépendances ------------------------------ */

export type ClientRef = { id: number; name: string; phone: string | null; email: string | null; address: string | null }
export type DuplicateClient = { id: number; name: string; phone: string | null; email: string | null }

/** Lectures/écritures, TOUTES scopées par le `companyId` passé (celui de la session). */
export type AdminBookingDeps = {
  findClient(companyId: number, clientId: number): Promise<ClientRef | null>
  /** Coordonnées d'une réservation de l'entreprise (client sans fiche enregistrée). */
  findBookingClient(companyId: number, bookingId: number): Promise<Omit<ClientRef, "id"> | null>
  findDuplicateClient(companyId: number, phone: string, email: string | null): Promise<DuplicateClient | null>
  /** Limite `maxCustomers` de la formule. */
  canAddClient(companyId: number): Promise<boolean>
  /** Gabarits actifs de l'entreprise. */
  listGabarits(companyId: number): Promise<{ id: number; name: string }[]>
  location(companyId: number): Promise<PublicLocation>
  travel(companyId: number, address: string): Promise<TravelResult>
  /** `buildQuote(selections, settings, travel)` (même moteur que la réservation en ligne). */
  quote(companyId: number, selections: BookingSelection[], travel: TravelResult | null): Promise<Quote>
  schedule(companyId: number, date: string): Promise<ScheduleContext>
  /** `{ error }` : refus revu sous verrou (doublon ou limite de formule apparus entre-temps), rien n'est écrit. */
  save(companyId: number, draft: AdminBookingDraft): Promise<{ id: number; reference: string } | { error: string }>
  sendConfirmation(bookingId: number): Promise<void>
}

export type AdminBookingDraftItem = {
  serviceId: number
  serviceName: string
  vehicleTypeId: number
  vehicleTypeName: string
  vehicleBrand: string
  vehicleModel: string
  vehiclePlate: string | null
  priceCents: number
  durationMin: number
  options: { optionId: number; optionName: string; priceCents: number; durationMin: number }[]
}

export type AdminBookingDraft = {
  clientId: number | null
  newClient: { name: string; phone: string; email: string | null; address: string | null } | null
  customerName: string
  customerEmail: string
  customerPhone: string
  travel: TravelResult
  atWorkshop: boolean
  travelFeeCents: number
  servicesCents: number
  optionsCents: number
  subtotalCents: number
  discountCents: 0
  totalCents: number
  depositCents: 0
  status: "confirmed"
  date: string
  startTime: string
  endTime: string
  totalDurationMin: number
  notes: string | null
  items: AdminBookingDraftItem[]
}

export type AdminBookingPreview = {
  lines: { vehicle: string; serviceName: string; lineTotalCents: number }[]
  travelFeeCents: number
  totalCents: number
  totalDurationMin: number
  endTime: string
  warnings: string[]
  /** Nouveau client dont le téléphone ou l'e-mail existe déjà. */
  duplicate: DuplicateClient | null
  hasEmail: boolean
}

export type PrepareResult =
  | { ok: true; preview: AdminBookingPreview; draft: AdminBookingDraft; input: AdminBookingInput }
  | { ok: false; error: string }

const UNAVAILABLE = "Cette prestation n'est plus disponible : rechargez la page."
export const CLIENT_LIMIT = "Limite de fiches clients de votre formule atteinte : choisissez une fiche existante ou changez de formule."

/* --------------------------- Préparation (aperçu) --------------------------- */

export async function prepareAdminBooking(deps: AdminBookingDeps, companyId: number, raw: unknown): Promise<PrepareResult> {
  const parsed = validateAdminBookingInput(raw)
  if (!parsed.ok) return parsed
  const input = parsed.value

  // 1. Client : existant (re-vérifié dans l'entreprise) ou nouveau (doublon recherché).
  let client: (Omit<ClientRef, "id"> & { id: number | null }) | null = null
  let duplicate: DuplicateClient | null = null
  if ("id" in input.client) {
    client = await deps.findClient(companyId, input.client.id)
    if (!client) return { ok: false, error: "Cette fiche client est introuvable : rechargez la page." }
  } else if ("bookingId" in input.client) {
    const known = await deps.findBookingClient(companyId, input.client.bookingId)
    if (!known) return { ok: false, error: "Ce client est introuvable : rechargez la page." }
    client = { ...known, id: null }
  } else {
    duplicate = await deps.findDuplicateClient(companyId, input.client.phone, input.client.email)
  }

  // 2. Gabarits de l'entreprise uniquement.
  const gabarits = await deps.listGabarits(companyId)
  const gabaritIds = new Set(gabarits.map((g) => g.id))
  if (input.lines.some((l) => !gabaritIds.has(l.vehicleTypeId))) {
    return { ok: false, error: "Gabarit inconnu : choisissez-en un dans la liste." }
  }

  // 3. Lieu et déplacement : atelier imposé → atelier, 0 € ; sinon adresse saisie (hors zone → 0 € + avertissement).
  const location = await deps.location(companyId)
  const atWorkshop = resolveLocationType(location, input.locationType) === "workshop" && Boolean(location.workshopAddress)
  let travel: TravelResult
  if (atWorkshop) {
    travel = { ok: true, address: location.workshopAddress!, lat: null, lng: null, distanceKm: 0, billedDistanceKm: 0, feeCents: 0 }
  } else {
    if (input.address.length < 5) return { ok: false, error: "Indiquez l'adresse du RDV." }
    travel = await deps.travel(companyId, input.address)
  }
  const travelOk: TravelResult = travel.ok ? travel : { ...travel, address: input.address, feeCents: 0 }

  // 4. Prix : moteur en ligne. Tout identifiant ignoré par buildQuote → refus.
  const selections: BookingSelection[] = input.lines.map((l, i) => ({
    uid: `l${i}`,
    serviceId: l.serviceId,
    vehicleTypeId: l.vehicleTypeId,
    optionIds: l.optionIds,
    brand: l.brand,
    model: l.model,
    ...(l.plate ? { plate: l.plate } : {}),
  }))
  const quote = await deps.quote(companyId, selections, travelOk)
  const bookable = checkBookableQuote(selections, quote)
  if (!bookable.ok) return { ok: false, error: quote.lines.length === selections.length ? bookable.error : UNAVAILABLE }
  const sameOptions = (got: number[], want: number[]) => got.length === new Set(want).size && got.every((id) => want.includes(id))
  const drift = quote.lines.some((l, i) => {
    const s = selections[i]
    return l.uid !== s.uid || l.serviceId !== s.serviceId || l.vehicleTypeId !== s.vehicleTypeId ||
      !sameOptions(l.options.map((o) => o.optionId), s.optionIds)
  })
  if (drift) return { ok: false, error: UNAVAILABLE }

  const totalCents = quote.subtotalCents + travelOk.feeCents
  const totalDurationMin = quote.totalDurationMin
  const endTime = toTime(Math.min(toMin(input.startTime) + totalDurationMin, 23 * 60 + 59))

  // 5. Avertissements (jamais bloquants).
  const ctx = await deps.schedule(companyId, input.date)
  const warnings = scheduleWarnings(ctx, {
    date: input.date,
    startTime: input.startTime,
    durationMin: totalDurationMin,
    lineCount: quote.lines.length,
  })
  const tw = atWorkshop ? null : travelWarning(travel)
  if (tw) warnings.push(tw)

  const items: AdminBookingDraftItem[] = quote.lines.map((line, i) => ({
    serviceId: line.serviceId,
    serviceName: line.serviceName,
    vehicleTypeId: line.vehicleTypeId,
    vehicleTypeName: line.vehicleTypeName,
    vehicleBrand: input.lines[i].brand,
    vehicleModel: input.lines[i].model,
    vehiclePlate: input.lines[i].plate,
    priceCents: line.priceCents,
    durationMin: line.durationMin,
    options: line.options,
  }))

  const nc = "name" in input.client ? input.client : null
  const email = client ? normalizeEmail(client.email) ?? "" : nc?.email ?? ""
  const draft: AdminBookingDraft = {
    clientId: client?.id ?? null,
    newClient: nc ? { name: nc.name, phone: nc.phone, email: nc.email, address: atWorkshop ? null : input.address || null } : null,
    customerName: client?.name ?? nc!.name,
    customerEmail: email,
    customerPhone: (client?.phone ?? nc?.phone ?? "").trim(),
    travel: travelOk,
    atWorkshop,
    travelFeeCents: travelOk.feeCents,
    servicesCents: quote.servicesCents,
    optionsCents: quote.optionsCents,
    subtotalCents: quote.subtotalCents,
    discountCents: 0,
    totalCents,
    depositCents: 0,
    status: "confirmed",
    date: input.date,
    startTime: input.startTime,
    endTime,
    totalDurationMin,
    notes: input.notes,
    items,
  }

  const preview: AdminBookingPreview = {
    lines: items.map((it, i) => ({
      vehicle: `${it.vehicleBrand} ${it.vehicleModel}`.trim(),
      serviceName: it.serviceName,
      lineTotalCents: quote.lines[i].lineTotalCents,
    })),
    travelFeeCents: travelOk.feeCents,
    totalCents,
    totalDurationMin,
    endTime,
    warnings,
    duplicate,
    hasEmail: EMAIL_RE.test(email),
  }
  return { ok: true, preview, draft, input }
}

/* ------------------------- Formulaire incomplet ------------------------- */

export type BookingFormState = {
  client: null | { kind: "existing" } | { kind: "new"; name: string; phone: string }
  lines: { brand: string; model: string; gabaritId: number | undefined; serviceId: number | undefined }[]
  date: string
  startTime: string
}

/** Première chose qui manque pour pouvoir créer le RDV (message affiché sous le bouton), ou `null`. */
export function missingForBooking(s: BookingFormState): string | null {
  if (!s.client) return "Choisissez une fiche client."
  if (s.client.kind === "new") {
    if (s.client.name.trim().length < 2) return "Indiquez le nom du client."
    if (!normalizePhone(s.client.phone)) return "Indiquez le téléphone du client."
  }
  if (!s.lines.length) return "Choisissez un véhicule."
  for (const l of s.lines) {
    if (!l.brand.trim() || !l.model.trim()) return "Indiquez la marque et le modèle du véhicule."
    if (!l.gabaritId) return "Choisissez le gabarit du véhicule."
    if (!l.serviceId) return "Choisissez une prestation."
  }
  if (!s.date || !s.startTime) return "Choisissez la date et l'heure."
  return null
}

/* ------------------------------- Création ------------------------------- */

export type CreateAdminBookingResult =
  | { ok: true; bookingId: number; reference: string }
  | { ok: false; error: string; warnings?: string[]; duplicate?: DuplicateClient; preview?: AdminBookingPreview }

export async function createAdminBooking(deps: AdminBookingDeps, companyId: number, raw: unknown): Promise<CreateAdminBookingResult> {
  const prep = await prepareAdminBooking(deps, companyId, raw)
  if (!prep.ok) return prep
  const { preview, draft, input } = prep

  if (preview.duplicate) {
    return { ok: false, error: `Cette fiche client existe déjà : ${preview.duplicate.name}. Choisissez sa fiche.`, duplicate: preview.duplicate }
  }
  if (draft.newClient && !(await deps.canAddClient(companyId))) return { ok: false, error: CLIENT_LIMIT }
  // Contrôles refaits ici : un total jamais affiché ou un avertissement non confirmé n'enregistre rien.
  if (input.expectedTotalCents !== preview.totalCents) {
    return { ok: false, error: "Le total a changé : vérifiez le nouveau montant puis validez à nouveau.", warnings: preview.warnings, preview }
  }
  if (preview.warnings.length && !(input.confirmWarnings && preview.warnings.every((w) => input.confirmedWarnings.includes(w)))) {
    return { ok: false, error: "Vérifiez les avertissements puis confirmez.", warnings: preview.warnings, preview }
  }

  const saved = await deps.save(companyId, draft)
  if ("error" in saved) return { ok: false, error: saved.error }
  // Le RDV est enregistré : un e-mail en échec ne doit jamais le faire annoncer « non enregistré ».
  if (input.sendEmail && preview.hasEmail) await deps.sendConfirmation(saved.id).catch((e) => console.error(`Confirmation par e-mail non envoyée (RDV ${saved.id})`, e))
  return { ok: true, bookingId: saved.id, reference: saved.reference }
}

/** Re-vérifie que l'entreprise de la requête (lue par le catalogue/tarifs) est bien celle de la session admin. */
export async function requestTenantIs(companyId: number): Promise<boolean> {
  const { resolveRequestTenant } = await import("@/lib/tenant")
  const t = await resolveRequestTenant()
  return !!t && t.id === companyId
}
