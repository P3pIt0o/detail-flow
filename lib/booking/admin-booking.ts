/**
 * L103 — Création d'un RDV par le pro (admin), reprise de GroomFlow (L112) et adaptée au detailing :
 * un véhicule (gabarit, marque, modèle), une prestation et ses options.
 *
 * Module PUR : toutes les lectures/écritures passent par `AdminBookingDeps`, construites par l'action serveur
 * avec le `companyId` de la session (`requireCompanyMember`). Le `companyId` n'est JAMAIS lu de la saisie :
 * `validateAdminBookingInput` ne recopie que les champs connus.
 *
 * Prix : même moteur que la réservation en ligne (`buildQuote` + offres automatiques `priceBooking`), sans code
 * promo ni acompte. Horaires, congés, chevauchements, capacité et zone ne bloquent jamais : ce sont des
 * avertissements que le pro confirme (« Créer quand même »).
 */

import { priceBooking } from "@/lib/booking/promotions-apply"
import type { EquivalenceRule, Promotion } from "@/lib/booking/promotions"
import type { PublicLocation } from "@/lib/booking/location-shared"
import type { BookingSelection, Quote, TravelResult } from "@/lib/booking/types"
import { normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"

/* ------------------------------- Saisie -------------------------------- */

export type AdminBookingInput = {
  client: { id: number } | { name: string; phone: string; email: string | null }
  vehicle: { vehicleTypeId: number; brand: string; model: string }
  serviceId: number
  optionIds: number[]
  date: string
  startTime: string
  /** Choix « À l'atelier » : retenu seulement si l'atelier est proposé (autorité serveur). */
  atWorkshop: boolean
  address: string
  notes: string | null
  sendEmail: boolean
  confirmWarnings: boolean
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null)
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const phoneOk = (p: string) => (normalizePhone(p)?.length ?? 0) >= 6

/** AAAA-MM-JJ et date réelle (refuse 2026-02-30). */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

type Parsed = { ok: true; value: AdminBookingInput } | { ok: false; error: string }

/** Valide la saisie du navigateur. Toute autre clé (dont `companyId` ou un prix) est ignorée. */
export function validateAdminBookingInput(raw: unknown): Parsed {
  const r = (raw ?? {}) as Record<string, unknown>
  const rc = (r.client ?? {}) as Record<string, unknown>

  let client: AdminBookingInput["client"]
  if (rc.id != null) {
    const id = posInt(rc.id)
    if (!id) return { ok: false, error: "Cette fiche client est introuvable : rechargez la page." }
    client = { id }
  } else {
    const name = str(rc.name).slice(0, 120)
    const phone = str(rc.phone).slice(0, 40)
    const email = str(rc.email).toLowerCase().slice(0, 200)
    if (name.length < 2) return { ok: false, error: "Indiquez le nom de la personne." }
    if (!phoneOk(phone)) return { ok: false, error: "Indiquez le téléphone de la personne." }
    if (email && !EMAIL_RE.test(email)) return { ok: false, error: "L'adresse e-mail n'est pas valide : corrigez-la ou laissez-la vide." }
    client = { name, phone, email: email || null }
  }

  const rv = (r.vehicle ?? {}) as Record<string, unknown>
  const vehicleTypeId = posInt(rv.vehicleTypeId)
  if (!vehicleTypeId) return { ok: false, error: "Choisissez le gabarit du véhicule." }
  const brand = str(rv.brand).slice(0, 60)
  const model = str(rv.model).slice(0, 60)
  if (!brand || !model) return { ok: false, error: "Indiquez la marque et le modèle du véhicule." }

  const serviceId = posInt(r.serviceId)
  if (!serviceId) return { ok: false, error: "Choisissez une prestation." }
  const rawOptions = Array.isArray(r.optionIds) ? r.optionIds.slice(0, 50) : []
  const optionIds = [...new Set(rawOptions.map(posInt))]
  if (optionIds.some((o) => o == null)) return { ok: false, error: "Une option choisie n'est plus disponible : rechargez la page." }

  const date = str(r.date)
  if (!isValidIsoDate(date)) return { ok: false, error: "Date invalide : choisissez un jour dans le calendrier." }
  const startTime = str(r.startTime)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return { ok: false, error: "Heure invalide : choisissez une heure de début." }

  return {
    ok: true,
    value: {
      client,
      vehicle: { vehicleTypeId, brand, model },
      serviceId,
      optionIds: optionIds as number[],
      date,
      startTime,
      atWorkshop: r.atWorkshop === true,
      address: str(r.address).slice(0, 300),
      notes: str(r.notes).slice(0, 1000) || null,
      sendEmail: r.sendEmail === true,
      confirmWarnings: r.confirmWarnings === true,
    },
  }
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
  /** Agenda du téléphone (L82), en minutes. */
  external: { fullDay: boolean; ranges: { start: number; end: number }[] }
  /** Véhicules déjà prévus ce jour-là. */
  bookedCount: number
  bufferMin: number
  maxPerDay: number
}

/** Mêmes règles que `getAvailability` / `createBookingAction`, en avertissements. */
export function scheduleWarnings(
  ctx: ScheduleContext,
  s: { date: string; startTime: string; durationMin: number; vehicleCount: number },
): string[] {
  const out: string[] = []
  const start = toMin(s.startTime)
  const end = start + s.durationMin
  const dow = new Date(`${s.date}T12:00:00Z`).getUTCDay()
  const day = ctx.hours.find((h) => h.dayOfWeek === dow)
  if (!day || !day.isOpen) out.push(`Votre agenda est fermé le ${DAYS[dow]}.`)
  else if (start < toMin(day.openTime) || end > toMin(day.closeTime))
    out.push(`Ce créneau est hors de vos horaires (${day.openTime.slice(0, 5)} – ${day.closeTime.slice(0, 5)}).`)

  for (const t of ctx.timeOff.filter((r) => s.date >= r.startDate && s.date <= r.endDate)) {
    if (!t.startTime || !t.endTime) out.push("Ce jour est marqué en congé ou indisponible.")
    else if (start < toMin(t.endTime) && end > toMin(t.startTime))
      out.push(`Ce créneau chevauche une indisponibilité (${t.startTime.slice(0, 5)} – ${t.endTime.slice(0, 5)}).`)
  }

  if (ctx.external.fullDay || ctx.external.ranges.some((r) => start < r.end && end > r.start))
    out.push("Ce créneau chevauche un événement de l'agenda de votre téléphone.")

  for (const b of ctx.active) {
    if (start < toMin(b.endTime) + ctx.bufferMin && end + ctx.bufferMin > toMin(b.startTime))
      out.push(`Ce créneau chevauche ${b.customerName ? `le RDV de ${b.customerName}` : "un autre RDV"} (${b.startTime} – ${b.endTime}).`)
  }

  if (ctx.bookedCount + s.vehicleCount > ctx.maxPerDay)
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

/* ----------------------------- Dépendances ------------------------------ */

export type ClientRef = { id: number; name: string; phone: string | null; email: string | null; address: string | null }

/** Lectures/écritures, TOUTES scopées par le `companyId` passé (celui de la session). */
export type AdminBookingDeps = {
  findClient(companyId: number, clientId: number): Promise<ClientRef | null>
  findDuplicateClient(companyId: number, phone: string, email: string | null): Promise<{ id: number; name: string } | null>
  /** Limite `maxCustomers` de la formule. */
  canAddClient(companyId: number): Promise<boolean>
  /** Gabarits, prestations et options actifs de l'entreprise. */
  catalog(companyId: number): Promise<{ gabaritIds: number[]; serviceIds: number[]; optionIds: number[] }>
  location(companyId: number): Promise<PublicLocation>
  travel(companyId: number, address: string): Promise<TravelResult>
  quote(companyId: number, selections: BookingSelection[], travel: TravelResult | null): Promise<Quote>
  promotions(companyId: number): Promise<{ ok: true; promotions: Promotion[]; equivalences: EquivalenceRule[] } | { ok: false }>
  schedule(companyId: number, date: string, slot: { startMin: number; durationMin: number; serviceIds: number[] }): Promise<ScheduleContext>
  /** `{ error }` : refus revu sous verrou (doublon ou limite de formule apparus entre-temps), rien n'est écrit. */
  save(companyId: number, draft: AdminBookingDraft): Promise<{ id: number; reference: string } | { error: string }>
  sendConfirmation(bookingId: number): Promise<void>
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
  discountCents: number
  totalCents: number
  depositCents: 0
  status: "confirmed"
  date: string
  startTime: string
  endTime: string
  totalDurationMin: number
  notes: string | null
  promotion: { discountCents: number; snapshot: unknown } | null
  item: {
    serviceId: number
    serviceName: string
    vehicleTypeId: number
    vehicleTypeName: string
    vehicleBrand: string
    vehicleModel: string
    priceCents: number
    durationMin: number
    options: { optionId: number; optionName: string; priceCents: number; durationMin: number }[]
  }
}

export type AdminBookingPreview = {
  serviceName: string
  normalCents: number
  travelFeeCents: number
  applied: { name: string; discountCents: number }[]
  discountCents: number
  totalCents: number
  totalDurationMin: number
  endTime: string
  warnings: string[]
  /** Nouveau client dont le téléphone ou l'e-mail existe déjà. */
  duplicate: { id: number; name: string } | null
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
  let client: ClientRef | null = null
  let duplicate: { id: number; name: string } | null = null
  if ("id" in input.client) {
    client = await deps.findClient(companyId, input.client.id)
    if (!client) return { ok: false, error: "Cette fiche client est introuvable : rechargez la page." }
  } else {
    duplicate = await deps.findDuplicateClient(companyId, input.client.phone, input.client.email)
  }

  // 2. Gabarit, prestation et options : de CETTE entreprise.
  const catalog = await deps.catalog(companyId)
  if (!catalog.gabaritIds.includes(input.vehicle.vehicleTypeId)) return { ok: false, error: "Gabarit inconnu : choisissez-en un dans la liste." }
  if (!catalog.serviceIds.includes(input.serviceId) || input.optionIds.some((o) => !catalog.optionIds.includes(o)))
    return { ok: false, error: UNAVAILABLE }

  // 3. Lieu et déplacement : atelier imposé ou choisi → atelier, 0 € ; sinon adresse saisie (hors zone → 0 € + avertissement).
  const location = await deps.location(companyId)
  const atWorkshop = Boolean(location.workshop && location.workshopAddress && (!location.mobile || input.atWorkshop))
  let travel: TravelResult
  if (atWorkshop) {
    travel = { ok: true, address: location.workshopAddress!, lat: null, lng: null, distanceKm: 0, billedDistanceKm: 0, feeCents: 0 }
  } else {
    if (input.address.length < 5) return { ok: false, error: "Indiquez l'adresse du RDV." }
    travel = await deps.travel(companyId, input.address)
  }
  const travelOk: TravelResult = travel.ok ? travel : { ...travel, address: input.address, feeCents: 0 }

  // 4. Prix : moteur en ligne. Toute ligne ou option ignorée par le moteur → refus (jamais un autre prix que la saisie).
  const selection: BookingSelection = {
    uid: "v1",
    serviceId: input.serviceId,
    vehicleTypeId: input.vehicle.vehicleTypeId,
    optionIds: input.optionIds,
  }
  const quote = await deps.quote(companyId, [selection], travelOk)
  const line = quote.lines[0]
  const sameOptions = line && line.options.length === input.optionIds.length && line.options.every((o) => input.optionIds.includes(o.optionId))
  if (quote.lines.length !== 1 || line.serviceId !== input.serviceId || line.vehicleTypeId !== input.vehicle.vehicleTypeId || !sameOptions)
    return { ok: false, error: UNAVAILABLE }

  const promo = await deps.promotions(companyId)
  if (!promo.ok) return { ok: false, error: "Le calcul du prix est momentanément indisponible : réessayez dans un instant." }
  const pricing = priceBooking({ quote, promotions: promo.promotions, equivalences: promo.equivalences, code: null })
  const billed = pricing.lines[0]
  if (pricing.lines.length !== 1 || !billed) return { ok: false, error: UNAVAILABLE }
  const totalCents = pricing.subtotalCents + travelOk.feeCents - pricing.discountCents
  const endTime = toTime(Math.min(toMin(input.startTime) + pricing.totalDurationMin, 23 * 60 + 59))

  // 5. Avertissements (jamais bloquants).
  const ctx = await deps.schedule(companyId, input.date, {
    startMin: toMin(input.startTime),
    durationMin: pricing.totalDurationMin,
    serviceIds: [billed.serviceId],
  })
  const warnings = scheduleWarnings(ctx, { date: input.date, startTime: input.startTime, durationMin: pricing.totalDurationMin, vehicleCount: 1 })
  const tw = atWorkshop ? null : travelWarning(travel)
  if (tw) warnings.push(tw)

  const nc = "id" in input.client ? null : input.client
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
    servicesCents: billed.priceCents,
    optionsCents: billed.options.reduce((a, o) => a + o.priceCents, 0),
    subtotalCents: pricing.subtotalCents,
    discountCents: pricing.discountCents,
    totalCents,
    depositCents: 0,
    status: "confirmed",
    date: input.date,
    startTime: input.startTime,
    endTime,
    totalDurationMin: pricing.totalDurationMin,
    notes: input.notes,
    promotion: pricing.snapshot ? { discountCents: pricing.promotionDiscountCents, snapshot: pricing.snapshot } : null,
    item: {
      serviceId: billed.serviceId,
      serviceName: billed.serviceName,
      vehicleTypeId: billed.vehicleTypeId,
      vehicleTypeName: billed.vehicleTypeName,
      vehicleBrand: input.vehicle.brand,
      vehicleModel: input.vehicle.model,
      priceCents: billed.priceCents,
      durationMin: billed.durationMin,
      options: billed.options,
    },
  }

  const preview: AdminBookingPreview = {
    serviceName: billed.serviceName,
    normalCents: pricing.subtotalCents,
    travelFeeCents: travelOk.feeCents,
    applied: (pricing.snapshot?.promotions ?? []).map((p) => ({ name: p.name, discountCents: p.discountCents })),
    discountCents: pricing.discountCents,
    totalCents,
    totalDurationMin: pricing.totalDurationMin,
    endTime,
    warnings,
    duplicate,
    hasEmail: EMAIL_RE.test(email),
  }
  return { ok: true, preview, draft, input }
}

/* ------------------------------- Création ------------------------------- */

export type CreateAdminBookingResult =
  | { ok: true; bookingId: number; reference: string }
  | { ok: false; error: string; warnings?: string[]; duplicate?: { id: number; name: string } }

export async function createAdminBooking(deps: AdminBookingDeps, companyId: number, raw: unknown): Promise<CreateAdminBookingResult> {
  const prep = await prepareAdminBooking(deps, companyId, raw)
  if (!prep.ok) return prep
  const { preview, draft, input } = prep

  if (preview.duplicate) {
    return { ok: false, error: `Cette fiche client existe déjà : ${preview.duplicate.name}. Choisissez sa fiche.`, duplicate: preview.duplicate }
  }
  if (draft.newClient && !(await deps.canAddClient(companyId))) return { ok: false, error: CLIENT_LIMIT }
  // Contrôle refait ici : un avertissement non confirmé n'enregistre rien.
  if (preview.warnings.length && !input.confirmWarnings) {
    return { ok: false, error: "Vérifiez les avertissements puis confirmez.", warnings: preview.warnings }
  }

  const saved = await deps.save(companyId, draft)
  if ("error" in saved) return { ok: false, error: saved.error }
  // Le RDV est enregistré : un e-mail en échec ne doit jamais le faire annoncer « non enregistré ».
  if (input.sendEmail && preview.hasEmail)
    await deps.sendConfirmation(saved.id).catch((e) => console.error(`Confirmation par e-mail non envoyée (RDV ${saved.id})`, e))
  return { ok: true, bookingId: saved.id, reference: saved.reference }
}
