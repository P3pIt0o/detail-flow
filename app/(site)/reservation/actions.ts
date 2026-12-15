"use server"

/**
 * ============================================================================
 *  ACTIONS SERVEUR — RÉSERVATION
 * ============================================================================
 *  Toute la logique sensible (prix, déplacement, créneaux, anti-doublon) est
 *  recalculée ici. Les montants et distances envoyés par le client ne sont
 *  JAMAIS utilisés pour la facturation : ils sont recalculés depuis la base.
 * ============================================================================
 */

import { db } from "@/lib/db"
import { bookings, bookingItems, bookingItemOptions } from "@/lib/db/schema"
import { sendBookingCreatedEmails } from "@/lib/email/notifications"
import { notifyPushEvent } from "@/lib/push/notify"
import {
  getSettings,
  getServices,
  getOptions,
  getServicePrices,
  getActiveBookingsForDate,
  countVehiclesForDate,
  getBookingByReference,
} from "@/lib/booking/queries"
import { buildQuote, computeDeposit } from "@/lib/booking/pricing"
import { computeTravel, geocodeAddress } from "@/lib/booking/travel"
import { sameDayPoints } from "@/lib/flow/store"
import { nearbySlots } from "@/lib/flow/tour"
import { validatePromoCode, consumePromoCode, normalizePromoCode, type PromoInvalidReason } from "@/lib/promo/service"
import type { AppliedPromo } from "@/lib/booking/types"
import { getAvailability, createAvailabilityContext, timeToMinutes, minutesToTime } from "@/lib/booking/availability"
import { createFirstAvailableCache, isValidSearch } from "@/lib/booking/first-available"
import { getExternalBusyForDate } from "@/lib/calendar-sync/store"
import type { BookingSelection, TravelResult } from "@/lib/booking/types"
import { getLocationConfig, setBookingLocationType, getBookingLocationType } from "@/lib/booking/location"
import { toPublicLocation, resolveLocationType, type LocationType } from "@/lib/booking/location-shared"
import { resolvePublicRequestTenant, resolveRequestTenant, tenantAcceptsBookings } from "@/lib/tenant"
import { recordBookingCompleted } from "@/lib/analytics/queries"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { willRequireOnlinePayment } from "@/lib/payments/mode"
import { canUseFeature } from "@/lib/licensing/enforce"
import { isBookingRateLimited, isPromoRateLimited, isSearchRateLimited, BOOKING_RATE_LIMITED_MESSAGE } from "@/lib/booking/rate-limit"
import { getPromotionData, loadPromotionData, setBookingPromotionSnapshot } from "@/lib/booking/promotions-store"
import {
  MAX_BOOKING_LINES,
  billedQuote,
  bookingSuggestions,
  priceBooking,
  quoteToCart,
  trustedVehicleKeys,
  type BookingSuggestion,
  type CodeStatus,
} from "@/lib/booking/promotions-apply"
import { describeAdjustment, type ItemRef } from "@/lib/booking/promotions"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { eq, sql } from "drizzle-orm"
import { randomBytes } from "crypto"
import { recordCampaignBooking } from "@/lib/ad-campaigns/store"
import {
  bookingPaymentMode,
  loadLegacyDeposit,
  loadTransferInstructions,
  startTransferDeposit,
  type TransferInstructions,
} from "@/lib/booking/deposit"
import { zonedToUtcMs } from "@/lib/calendar-sync/ics-parse"
import { giftCardOnlyBookingId } from "@/lib/booking/page-data"

/* -------------------------------------------------------------------------- */
/*  Devis en direct (appelé quand le client modifie ses choix)               */
/* -------------------------------------------------------------------------- */

/** Récapitulatif chiffré par le serveur (L22) : identique au montant que createBookingAction enregistrera. */
export type QuotePricing = {
  normalCents: number
  travelFeeCents: number
  applied: { name: string; discountCents: number }[]
  /** `unverified` (L24) : limite de vérification atteinte, prix calculé sans le code. */
  code: { code: string; status: CodeStatus | "invalid" | "unverified"; discountCents: number } | null
  /** Explications des corrections du panier (même traitement facturé une seule fois…). */
  notes: string[]
  discountCents: number
  totalCents: number
  depositCents: number
  totalDurationMin: number
}

export async function getQuoteAction(selections: BookingSelection[], address?: string, promoCode?: string) {
  if (!Array.isArray(selections) || selections.length > MAX_BOOKING_LINES) throw new Error("Trop de prestations.")
  const settings = await getSettings()
  const travel = address && address.trim().length >= 5 ? await computeTravel(address, settings) : null
  // L159 : le tenant est obligatoire (comme validatePromoCodeAction et createBookingAction) : sans entreprise, aucun devis.
  const tenant = await resolveRequestTenant()
  if (!tenant) notFound()
  const quote = await buildQuote(selections, settings, travel, null, tenant)
  const data = await getPromotionData(tenant)
  // L22 : regroupement de confiance des lignes d'un même véhicule (même calcul que la réservation).
  const vehicleKeys = trustedVehicleKeys(quote.lines, selections)
  const p = priceBooking({ quote, promotions: data.promotions, equivalences: data.equivalences, code: null, vehicleKeys })
  const totalCents = p.subtotalCents + quote.travelFeeCents - p.discountCents
  const promotions = p.engineUsed
    ? { discountCents: p.discountCents, totalCents, depositCents: computeDeposit(totalCents, settings), totalDurationMin: p.totalDurationMin, applied: p.snapshot?.promotions ?? [], adjustments: p.adjustments }
    : null

  // Code promo éventuel : même validation et même arbitrage qu'à la réservation.
  let codeStatus: CodeStatus | "invalid" | "unverified" = "none"
  let withCode = p
  const code = promoCode?.trim()
  if (code && tenant) {
    // L24 : limite atteinte => code ni vérifié ni appliqué ; le récapitulatif interdit la confirmation.
    if (await isPromoRateLimited(await headers())) codeStatus = "unverified"
    else {
      // Conditions du code vérifiées sur ce qui est réellement facturé.
      const res = await validatePromoCode({ companyId: tenant.id, code, quote: { ...quote, ...billedQuote(p) } })
      if (!res.valid) codeStatus = "invalid"
      else {
        withCode = priceBooking({
          quote,
          promotions: data.promotions,
          equivalences: data.equivalences,
          code: { code: res.normalizedCode, discountCents: res.discountCents, targetServiceIds: res.targetServiceIds, percent: res.discountType === "percent" ? res.discountValue : null },
          vehicleKeys,
        })
        codeStatus = withCode.codeStatus
      }
    }
  }
  // Un code écarté n'est jamais appliqué : le total annoncé est celui sans code.
  const final = codeStatus === "applied" ? withCode : p
  const names = new Map<string, string>()
  for (const l of quote.lines) {
    names.set(`service:${l.serviceId}`, l.serviceName)
    for (const o of l.options) names.set(`option:${o.optionId}`, o.optionName)
  }
  const [catalogServices, catalogOptions, prices] = tenant && (data.promotions.length || data.equivalences.length || data.upsells.length)
    ? await Promise.all([getServices(tenant.id), getOptions(tenant.id), getServicePrices(tenant.id)])
    : [[], [], []]
  for (const s of catalogServices) names.set(`service:${s.id}`, s.name)
  for (const o of catalogOptions) names.set(`option:${o.id}`, o.name)
  const label = (r: ItemRef) => names.get(`${r.type}:${r.id}`)
  const finalTotal = final.subtotalCents + quote.travelFeeCents - final.discountCents
  const pricing: QuotePricing = {
    normalCents: final.subtotalCents,
    travelFeeCents: quote.travelFeeCents,
    applied: (final.snapshot?.promotions ?? []).map((x) => ({ name: x.name, discountCents: x.discountCents })),
    code: code ? { code: normalizePromoCode(code), status: codeStatus, discountCents: codeStatus === "applied" ? final.codeDiscountCents : 0 } : null,
    notes: final.adjustments.map((a) => describeAdjustment(a, (r) => label(r) ?? "élément")),
    discountCents: final.discountCents,
    totalCents: finalTotal,
    depositCents: computeDeposit(finalTotal, settings),
    totalDurationMin: final.totalDurationMin,
  }

  // Au plus 2 suggestions, jamais d'ajout automatique ; éléments masqués exclus.
  const keyByUid = new Map(quote.lines.map((l, i) => [l.uid, vehicleKeys[i]] as const))
  const typeOfKey = new Map<string, number>()
  quote.lines.forEach((l, i) => typeOfKey.set(vehicleKeys[i], l.vehicleTypeId))
  const suggestions: BookingSuggestion[] = catalogServices.length
    ? bookingSuggestions({
        cart: quoteToCart(final.lines, final.lines.map((l) => keyByUid.get(l.uid) ?? l.uid)),
        promotions: data.promotions,
        equivalences: data.equivalences,
        upsells: data.upsells,
        label,
        catalog: {
          optionPriceCents: (id) => catalogOptions.find((o) => o.id === id)?.priceCents,
          servicePriceCents: (key, id) => {
            const svc = catalogServices.find((x) => x.id === id)
            if (!svc) return undefined
            const t = typeOfKey.get(key)
            return prices.find((x) => x.serviceId === id && x.vehicleTypeId === t)?.priceCents ?? svc.basePriceCents
          },
        },
      })
    : []

  return { quote, depositType: settings.depositType, depositValue: settings.depositValue, promotions, pricing, suggestions }
}

/* -------------------------------------------------------------------------- */
/*  Aperçu d'un code promo (validation serveur, SANS consommation)            */
/* -------------------------------------------------------------------------- */

export type PromoPreviewResult =
  | { ok: true; code: string; discountType: "percent" | "fixed"; discountValue: number; discountCents: number }
  | { ok: false; reason: PromoInvalidReason | "rate_limited" }

/**
 * Valide un code promo pour la sélection courante et renvoie la remise calculée.
 * Le montant est TOUJOURS recalculé côté serveur ; le navigateur ne décide rien.
 * Aucune consommation ici (le compteur n'augmente qu'à la création du booking).
 */
export async function validatePromoCodeAction(input: {
  selections: BookingSelection[]
  code: string
}): Promise<PromoPreviewResult> {
  const tenant = await resolveRequestTenant()
  if (!tenant) notFound()
  // L24 : limite booking-promo vérifiée avant toute lecture du catalogue ou du code (code vide : jamais limité).
  if (input?.code?.trim() && (await isPromoRateLimited(await headers()))) return { ok: false, reason: "rate_limited" }

  if (!Array.isArray(input?.selections) || input.selections.length > MAX_BOOKING_LINES) return { ok: false, reason: "empty" }
  const settings = await getSettings(tenant.id)
  const quote = await buildQuote(input.selections, settings, null, null, tenant)
  // L20/L22 : offres du tenant et panier normalisé (même calcul que la réservation).
  const data = await getPromotionData(tenant)
  const vehicleKeys = trustedVehicleKeys(quote.lines, input.selections)
  const base = priceBooking({ quote, promotions: data.promotions, equivalences: data.equivalences, code: null, vehicleKeys })
  // Conditions du code (minimum d'achat, prestations visées) vérifiées sur ce qui est réellement facturé.
  const res = await validatePromoCode({
    companyId: tenant.id,
    code: input.code,
    quote: { ...quote, ...billedQuote(base) },
  })
  if (!res.valid) return { ok: false, reason: res.reason }
  const p = priceBooking({
    quote,
    promotions: data.promotions,
    equivalences: data.equivalences,
    vehicleKeys,
    code: {
      code: res.normalizedCode,
      discountCents: res.discountCents,
      targetServiceIds: res.targetServiceIds,
      percent: res.discountType === "percent" ? res.discountValue : null,
    },
  })
  if (p.codeStatus === "rejected_not_combinable") return { ok: false, reason: "not_combinable" }
  if (p.codeStatus !== "applied") return { ok: false, reason: "no_eligible_amount" }
  return {
    ok: true,
    code: res.normalizedCode,
    discountType: res.discountType,
    discountValue: res.discountValue,
    discountCents: p.codeDiscountCents,
  }
}

/* -------------------------------------------------------------------------- */
/*  Créneaux disponibles pour une date                                        */
/* -------------------------------------------------------------------------- */

export async function getAvailabilityAction(dateStr: string, durationMin: number, vehicleCount: number) {
  return getAvailability(dateStr, durationMin, vehicleCount)
}

/**
 * Disponibilités de plusieurs dates (Booking V2 : cartes de dates). Réutilise
 * STRICTEMENT le même moteur `getAvailability`, jour par jour. Borné à 14 dates
 * par appel pour éviter tout abus.
 */
export async function getAvailabilityRangeAction(dates: string[], durationMin: number, vehicleCount: number) {
  const safe = (Array.isArray(dates) ? dates : []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 14)
  return Promise.all(safe.map((d) => getAvailability(d, durationMin, vehicleCount)))
}

/**
 * L73 : première date disponible (plafond 180 jours fixé côté serveur, jamais
 * fourni par le client). Même moteur `getAvailability`, tenant de la requête.
 */
const firstAvailableCache = createFirstAvailableCache()

export async function findFirstAvailableDateAction(
  durationMin: number,
  vehicleCount: number,
): Promise<string | null | { rateLimited: true }> {
  if (!isValidSearch(durationMin, vehicleCount)) return null
  // Tenant de la requête publique (jamais fourni par le client) : sert de clé à la limite et à la mémoire courte.
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) return null
  // L84 : limite vérifiée à chaque appel, avant la mémoire courte et toute lecture.
  if (await isSearchRateLimited(await headers(), tenant.id)) return { rateLimited: true }
  // Contexte propre à CETTE recherche : réglages, horaires et congés lus une seule fois.
  const context = createAvailabilityContext()
  return firstAvailableCache.run(String(tenant.id), {
    from: new Date(),
    durationMin,
    vehicleCount,
    getDay: (date, duration, count) => getAvailability(date, duration, count, context),
  })
}

/**
 * L131 — créneaux conseillés (3 au plus) d'une date : ceux proches en heure d'un
 * rendez-vous déjà prévu à 5 km au plus. Le serveur géocode lui-même l'adresse et
 * recalcule les créneaux ; seules des heures déjà proposées sont renvoyées (ni
 * adresse, ni distance, ni nombre de rendez-vous). Limite anti-abus L84.
 * Risque accepté (plan L131) : une liste non vide laisse deviner qu'un rendez-vous
 * existe à 5 km ce jour-là, et l'ordre son heure approximative. La limite L84
 * (par IP) freine le sondage d'adresses sans l'empêcher totalement.
 */
export async function getAdvisedSlotsAction(
  address: string,
  dateStr: string,
  durationMin: number,
  vehicleCount: number,
): Promise<string[]> {
  if (typeof address !== "string" || address.trim().length < 5 || address.length > 300) return []
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !isValidSearch(durationMin, vehicleCount)) return []
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) return []
  if (await isSearchRateLimited(await headers(), tenant.id)) return []
  const sameDay = await sameDayPoints(tenant.id, dateStr)
  if (!sameDay.length) return []
  const day = await getAvailability(dateStr, durationMin, vehicleCount)
  if (!day.slots.length) return []
  const client = await geocodeAddress(address)
  return client ? nearbySlots(day.slots, sameDay, client) : []
}

/* -------------------------------------------------------------------------- */
/*  Récapitulatif d'une réservation créée (écran de succès Booking V2)        */
/* -------------------------------------------------------------------------- */

export type BookingSummary = {
  reference: string
  status: string
  date: string
  startTime: string
  endTime: string
  totalDurationMin: number
  address: string
  locationType: LocationType | null
  totalCents: number
  depositCents: number
  items: { serviceName: string; vehicleTypeName: string; vehicle: string; options: string[] }[]
  /** L185 — coordonnées de virement : seulement avec le jeton secret de la réservation. */
  transfer: TransferInstructions | null
  /** L185 — anciennes instructions tant qu'aucun IBAN n'est saisi (avec le jeton). */
  legacy: { methods: string[]; instructions: string } | null
  /** L185 — réservation pour laquelle proposer « J'ai une carte cadeau » (avec le jeton). */
  giftCardBookingId: number | null
}

/**
 * Relit la réservation RÉELLEMENT créée, bornée au tenant de la requête. Même
 * exposition que la page de confirmation publique (accès par référence), sans
 * aucune donnée personnelle du client.
 */
export async function getBookingSummaryAction(reference: string, token?: string): Promise<BookingSummary | null> {
  if (typeof reference !== "string" || !/^[A-Z0-9-]{4,40}$/.test(reference)) return null
  const tenant = await resolveRequestTenant()
  if (!tenant) return null
  const data = await getBookingByReference(reference, tenant.id)
  if (!data) return null
  const { booking, items } = data
  const transfer =
    typeof token === "string" && token === booking.manageToken && booking.status === "pending_deposit"
      ? await loadTransferInstructions(db, {
          companyId: tenant.id,
          bookingId: booking.id,
          reference: booking.reference,
          timeZone: tenant.timezone,
        }).catch(() => null)
      : null
  // Ancien texte libre : il peut contenir un IBAN, même protection par jeton.
  const legacy =
    !transfer && token && token === booking.manageToken && booking.status === "pending_deposit" && booking.depositCents > 0
      ? await loadLegacyDeposit(db, tenant.id).catch(() => null)
      : null
  return {
    transfer,
    legacy,
    giftCardBookingId:
      typeof token === "string" && token === booking.manageToken
        ? await giftCardOnlyBookingId(tenant.id, booking)
        : null,
    reference: booking.reference,
    status: booking.status,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
    totalDurationMin: booking.totalDurationMin,
    address: booking.address,
    locationType: await getBookingLocationType(booking.id),
    totalCents: booking.totalCents,
    depositCents: booking.depositCents,
    items: items.map((it) => ({
      serviceName: it.serviceName,
      vehicleTypeName: it.vehicleTypeName,
      vehicle: [it.vehicleBrand, it.vehicleModel].filter(Boolean).join(" "),
      options: it.options.map((o) => o.optionName),
    })),
  }
}

/* -------------------------------------------------------------------------- */
/*  Calcul du déplacement seul (retour d'adresse)                             */
/* -------------------------------------------------------------------------- */

export async function computeTravelAction(address: string) {
  const settings = await getSettings()
  return computeTravel(address, settings)
}

/* -------------------------------------------------------------------------- */
/*  Création de la réservation                                                */
/* -------------------------------------------------------------------------- */

export type CreateBookingInput = {
  selections: BookingSelection[]
  date: string
  startTime: string
  customer: { name: string; email: string; phone: string }
  address: string
  notes?: string
  /** Code promo saisi par le client (revalidé côté serveur, jamais de confiance). */
  promoCode?: string
  /** Lieu choisi par le client (revalidé contre la config du tenant). */
  locationType?: LocationType
  /** L100 — `utm_campaign` de la page (revérifié pour le tenant ; jamais bloquant). */
  campaignCode?: string
}

export type CreateBookingResult =
  /** `manageToken` (L185) : rendu au seul auteur de la réservation, pour voir les coordonnées bancaires. */
  | { ok: true; reference: string; payUrl?: string; manageToken?: string }
  | { ok: false; error: string; code?: "slot_taken" | "invalid" | "out_of_range" | "closed" | "rate_limited" }

/** Génère une référence lisible du type "DF-20260115-4821". */
function generateReference(dateStr: string): string {
  const compact = dateStr.replace(/-/g, "")
  const rand = Math.floor(1000 + Math.random() * 9000)
  return `DF-${compact}-${rand}`
}

/**
 * Jeton public de gestion du RDV : 24 octets aléatoires (192 bits) encodés en
 * base64url (URL-safe). Impossible à deviner ; ne contient aucune donnée
 * tenant/client. Permet au client non authentifié d'annuler son rendez-vous.
 */
function generateManageToken(): string {
  return randomBytes(24).toString("base64url")
}

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Début du rendez-vous (heure locale de l'entreprise). `null` si illisible : pas de plafond. */
function appointmentStart(date: string, startTime: string, timeZone: string | null | undefined): Date | null {
  const [y, mo, d] = date.split("-").map(Number)
  const [h, mi] = startTime.split(":").map(Number)
  try {
    const start = new Date(zonedToUtcMs(y, mo, d, h, mi, 0, timeZone || "Europe/Paris"))
    return Number.isNaN(start.getTime()) ? null : start
  } catch {
    return null
  }
}

export async function createBookingAction(input: CreateBookingInput): Promise<CreateBookingResult> {
  const { selections, date, startTime, customer, address, notes, promoCode } = input

  // 1. Validation de base des entrées.
  if (!selections?.length) return { ok: false, error: "Aucune prestation sélectionnée.", code: "invalid" }
  if (selections.length > MAX_BOOKING_LINES) return { ok: false, error: "Trop de prestations dans une même réservation.", code: "invalid" }
  // Marque et modèle du véhicule obligatoires (contrôle serveur indépendant de l'UI).
  for (const s of selections) {
    if (!s.brand?.trim() || !s.model?.trim()) {
      return { ok: false, error: "Champ obligatoire", code: "invalid" }
    }
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Date invalide.", code: "invalid" }
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) return { ok: false, error: "Créneau invalide.", code: "invalid" }
  if (!customer?.name?.trim()) return { ok: false, error: "Nom requis.", code: "invalid" }
  if (!emailRe.test(customer?.email ?? "")) return { ok: false, error: "Email invalide.", code: "invalid" }
  if (!customer?.phone?.trim()) return { ok: false, error: "Téléphone requis.", code: "invalid" }

  // Entreprise (tenant) courante : toutes les lectures/écritures y sont rattachées.
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) notFound()

  // Anti-abus (Vercel Firewall `booking-create`) : avant toute écriture DB,
  // calcul lourd, Stripe ou email. Aucun détail (seuil, IP, règle) exposé.
  if (await isBookingRateLimited(await headers())) {
    return { ok: false, error: BOOKING_RATE_LIMITED_MESSAGE, code: "rate_limited" }
  }

  // Contrôle serveur : une entreprise suspendue/archivée ou n'acceptant pas les
  // réservations (bookingMode = DISABLED) ne peut jamais créer de réservation,
  // même via un appel direct à la Server Action. Réutilise tenantAcceptsBookings().
  if (!tenantAcceptsBookings(tenant)) {
    return {
      ok: false,
      error: "Les réservations en ligne ne sont pas disponibles pour cette entreprise.",
      code: "closed",
    }
  }

  // Contrôle de licence (feature online_booking) — moteur central, tenant
  // résolu côté serveur. LEGACY (licensePlan = NULL) => autorisé (comportement
  // actuel strictement inchangé). Un tenant avec licence explicite SANS
  // online_booking ne peut pas créer de NOUVELLE réservation en ligne ; aucune
  // réservation existante n'est touchée et bookingMode n'est jamais modifié.
  if (!(await canUseFeature(tenant.id, "online_booking"))) {
    return {
      ok: false,
      error: "Les réservations en ligne ne sont pas disponibles pour cette entreprise.",
      code: "closed",
    }
  }

  const companyId = tenant.id

  const settings = await getSettings(companyId)

  // Mode vacances : prise de réservation suspendue. Contrôle serveur
  // indépendant de l'UI pour empêcher tout contournement.
  if (settings.vacationMode) {
    return {
      ok: false,
      error: "Les réservations en ligne sont momentanément fermées.",
      code: "closed",
    }
  }

  // 2. Lieu d'intervention (autorité serveur) : atelier imposé, déplacement
  //    imposé, ou choix client revalidé contre la configuration du tenant.
  const location = toPublicLocation(await getLocationConfig(companyId))
  const locationType = resolveLocationType(location, input.locationType)

  let travel: TravelResult
  if (locationType === "workshop" && location.workshopAddress) {
    // À l'atelier : aucune adresse client, aucun frais de déplacement.
    travel = {
      ok: true,
      address: location.workshopAddress,
      lat: null,
      lng: null,
      distanceKm: 0,
      billedDistanceKm: 0,
      feeCents: 0,
    }
  } else {
    if (!address?.trim() || address.trim().length < 5) return { ok: false, error: "Adresse invalide.", code: "invalid" }
    travel = await computeTravel(address, settings)
    if (!travel.ok) {
      if (travel.error === "out_of_range")
        return { ok: false, error: "Adresse hors de la zone d'intervention.", code: "out_of_range" }
      return { ok: false, error: "Adresse introuvable ou itinéraire impossible.", code: "invalid" }
    }
  }

  // 3. Recalcul du devis (autorité serveur).
  const quote = await buildQuote(selections, settings, travel, null, tenant)
  if (!quote.lines.length) return { ok: false, error: "Prestations invalides.", code: "invalid" }

  // 3a. Offres automatiques du tenant (L20). Base de promotions en erreur alors
  //     que les tables existent : refus, plutôt qu'un montant différent de
  //     l'aperçu. Migration absente ou Spirit/Rozan : aucune offre.
  const promoData = await loadPromotionData(tenant)
  if (!promoData.ok) {
    return { ok: false, error: "La réservation est momentanément indisponible. Merci de réessayer dans quelques instants.", code: "invalid" }
  }

  // 3b. Revalidation serveur du code promo (le navigateur n'est jamais cru).
  //     La remise et le total sont recalculés ici depuis la base.
  let appliedPromo: AppliedPromo | null = null
  let codeInput: { code: string; discountCents: number; targetServiceIds: number[] | null; percent: number | null } | null = null
  // L22 : regroupement de confiance des lignes d'un même véhicule, et panier normalisé.
  const vehicleKeys = trustedVehicleKeys(quote.lines, selections)
  if (promoCode?.trim()) {
    // Conditions du code (minimum d'achat, prestations visées) vérifiées sur ce qui
    // sera réellement facturé (doublons et même traitement retirés).
    const base = priceBooking({ quote, promotions: promoData.promotions, equivalences: promoData.equivalences, code: null, vehicleKeys })
    const promoRes = await validatePromoCode({
      companyId,
      code: promoCode,
      quote: { ...quote, ...billedQuote(base) },
      date,
      contact: customer,
    })
    if (!promoRes.valid) {
      const msg =
        promoRes.reason === "not_applicable_services"
          ? "Ce code ne s'applique pas à la prestation sélectionnée."
          : promoRes.reason === "wrong_customer"
            ? "Cette offre est personnelle : réservez avec l'e-mail ou le mobile auquel vous l'avez reçue, ou retirez le code."
            : promoRes.reason === "wrong_date"
              ? "Cette offre est valable uniquement le jour indiqué dans votre message."
              : "Code promo invalide ou indisponible."
      return { ok: false, error: msg, code: "invalid" }
    }
    codeInput = {
      code: promoRes.normalizedCode,
      discountCents: promoRes.discountCents,
      targetServiceIds: promoRes.targetServiceIds,
      percent: promoRes.discountType === "percent" ? promoRes.discountValue : null,
    }
    appliedPromo = {
      promoCodeId: promoRes.promoCodeId,
      code: promoRes.normalizedCode,
      discountType: promoRes.discountType,
      discountValue: promoRes.discountValue,
      discountCents: 0,
    }
  }

  // 3c. Arbitrage offres + code (moteur L17-B). Sans offre ni équivalence :
  //     calcul historique exact. Un code écarté n'est ni appliqué ni consommé.
  const pricing = priceBooking({
    quote,
    promotions: promoData.promotions,
    equivalences: promoData.equivalences,
    code: codeInput,
    vehicleKeys,
  })
  if (appliedPromo) {
    // Code saisi mais écarté (offre plus avantageuse ou plus rien à remiser,
    // ex. panier modifié depuis l'aperçu) : refus explicite, jamais un montant
    // différent de celui annoncé au client. Le code n'est pas consommé.
    if (pricing.codeStatus === "rejected_not_combinable") {
      return {
        ok: false,
        error: "Ce code promo ne se cumule pas avec l'offre déjà appliquée, plus avantageuse. Retirez le code pour finaliser votre réservation.",
        code: "invalid",
      }
    }
    if (pricing.codeStatus !== "applied") {
      return { ok: false, error: "Ce code promo ne s'applique plus à votre sélection. Retirez-le pour finaliser votre réservation.", code: "invalid" }
    }
    appliedPromo = { ...appliedPromo, discountCents: pricing.codeDiscountCents }
  }
  const billedLines = pricing.lines
  if (!billedLines.length) return { ok: false, error: "Prestations invalides.", code: "invalid" }
  const servicesCents = billedLines.reduce((s, l) => s + l.priceCents, 0)
  const optionsCents = billedLines.reduce((s, l) => s + l.options.reduce((a, o) => a + o.priceCents, 0), 0)
  const discountCents = pricing.discountCents

  // Totaux finaux (jamais négatifs) recalculés avec la remise validée.
  const finalTotalCents = pricing.subtotalCents + quote.travelFeeCents - discountCents
  const finalDepositCents = computeDeposit(finalTotalCents, settings)

  const startMin = timeToMinutes(startTime)
  const endMin = startMin + pricing.totalDurationMin
  const endTime = minutesToTime(endMin)
  const vehicleCount = billedLines.length

  const manageToken = generateManageToken()

  // 4. Transaction atomique + verrou par date pour empêcher les doublons.
  try {
    const result = await db.transaction(async (tx) => {
      // Sérialise les réservations concurrentes sur la même journée POUR UNE
      // MÊME entreprise. La clé combine companyId + date (variante à deux
      // entiers de pg_advisory_xact_lock) : deux entreprises différentes ne se
      // bloquent donc jamais mutuellement pour la même date.
      const dateKey = Number.parseInt(date.replace(/-/g, "").slice(2), 10) // ex: 260115
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, ${dateKey})`)

      // Re-vérifie la disponibilité DANS la transaction (anti-doublon fiable).
      const buffer = settings.bufferMin
      const active = await getActiveBookingsForDate(date, companyId)
      const overlaps = active.some((b) => {
        const bs = timeToMinutes(b.startTime)
        const be = timeToMinutes(b.endTime)
        return startMin < be + buffer && endMin + buffer > bs
      })
      if (overlaps) return { conflict: "slot_taken" as const }

      // L82 : agenda du téléphone (même règle que getAvailability, sans tampon).
      const external = await getExternalBusyForDate(companyId, date)
      if (external.fullDay || external.ranges.some((r) => startMin < r.end && endMin > r.start)) {
        return { conflict: "slot_taken" as const }
      }

      const booked = await countVehiclesForDate(date, companyId)
      if (booked + vehicleCount > settings.maxVehiclesPerDay) return { conflict: "slot_taken" as const }

      // Référence unique.
      let reference = generateReference(date)
      for (let i = 0; i < 5; i++) {
        const exists = await tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(eq(bookings.reference, reference))
          .limit(1)
        if (!exists.length) break
        reference = generateReference(date)
      }

      // Consommation ATOMIQUE du code promo (compteur +1 avec re-vérification
      // tenant/actif/limite dans la même requête). Si le code n'est plus
      // disponible (limite atteinte entre-temps), on refuse proprement.
      if (appliedPromo) {
        const consumed = await consumePromoCode(tx, companyId, appliedPromo.promoCodeId)
        if (!consumed) return { conflict: "promo_unavailable" as const }
      }

      // Insertion de la réservation (statut selon acompte).
      const status = finalDepositCents > 0 ? "pending_deposit" : "confirmed"
      const [inserted] = await tx
        .insert(bookings)
        .values({
          companyId,
          reference,
          manageToken,
          customerName: customer.name.trim(),
          customerEmail: customer.email.trim().toLowerCase(),
          customerPhone: customer.phone.trim(),
          address: travel.address,
          addressLat: travel.lat ? String(travel.lat) : null,
          addressLng: travel.lng ? String(travel.lng) : null,
          distanceKm: String(travel.distanceKm),
          billedDistanceKm: String(travel.billedDistanceKm),
          travelFeeCents: travel.feeCents,
          servicesCents,
          optionsCents,
          subtotalCents: pricing.subtotalCents,
          promoCodeId: appliedPromo?.promoCodeId ?? null,
          promoCodeSnapshot: appliedPromo
            ? {
                code: appliedPromo.code,
                discountType: appliedPromo.discountType,
                discountValue: appliedPromo.discountValue,
                discountCents: appliedPromo.discountCents,
              }
            : null,
          discountCents,
          totalCents: finalTotalCents,
          depositCents: finalDepositCents,
          date,
          startTime,
          endTime,
          totalDurationMin: pricing.totalDurationMin,
          status,
          notes: notes?.trim() || null,
        })
        .returning({ id: bookings.id, reference: bookings.reference })

      // Index des détails véhicule saisis par le client (par uid de ligne).
      const detailsByUid = new Map(
        selections.map((s) => [s.uid, { brand: s.brand, model: s.model, plate: s.plate }]),
      )

      // Détail figé des offres appliquées (colonnes L19 ; sans migration : rien).
      if (pricing.snapshot) {
        await setBookingPromotionSnapshot(tx, companyId, inserted.id, pricing.promotionDiscountCents, pricing.snapshot)
      }

      // Lignes (véhicules) + options — panier normalisé (même traitement jamais facturé deux fois).
      for (const line of billedLines) {
        const details = detailsByUid.get(line.uid)
        const [item] = await tx
          .insert(bookingItems)
          .values({
            bookingId: inserted.id,
            serviceId: line.serviceId,
            serviceName: line.serviceName,
            vehicleTypeId: line.vehicleTypeId,
            vehicleTypeName: line.vehicleTypeName,
            vehicleBrand: details?.brand?.trim() || null,
            vehicleModel: details?.model?.trim() || null,
            vehiclePlate: details?.plate?.trim() || null,
            priceCents: line.priceCents,
            durationMin: line.durationMin,
          })
          .returning({ id: bookingItems.id })

        if (line.options.length) {
          await tx.insert(bookingItemOptions).values(
            line.options.map((o) => ({
              bookingItemId: item.id,
              optionId: o.optionId,
              optionName: o.optionName,
              priceCents: o.priceCents,
              durationMin: o.durationMin,
            })),
          )
        }
      }

      return { id: inserted.id, reference: inserted.reference }
    })

    if ("conflict" in result) {
      if (result.conflict === "promo_unavailable") {
        return { ok: false, error: "Code promo invalide ou indisponible.", code: "invalid" }
      }
      return { ok: false, error: "Ce créneau vient d'être réservé. Merci d'en choisir un autre.", code: "slot_taken" }
    }

    // Lieu retenu (avant les emails, qui l'affichent). Défensif : sans migration,
    // l'adresse enregistrée suffit.
    await setBookingLocationType(result.id, locationType === "workshop" && location.workshopAddress ? "workshop" : "client")

    // L100 — réservation arrivée par le lien d'une campagne pub. Ne lève jamais :
    // sans migration ou avec un code inconnu, la réservation reste valide.
    if (input.campaignCode) await recordCampaignBooking(companyId, result.id, input.campaignCode).catch(() => false)

    // Analytics (V1) : réservation terminée. companyId résolu côté serveur.
    // Non bloquant : un échec de compteur n'invalide jamais la réservation.
    void recordBookingCompleted(companyId).catch(() => {})

    // Paiement en ligne (OPTIONNEL). Si le tenant a activé les paiements, on
    // dirige le client vers la page de paiement DetailFlow. Sinon, comportement
    // actuel inchangé (aucune dépendance à un provider).
    const paymentConfig = await getCompanyPaymentConfig(companyId)
    const canUsePayments = await canUseFeature(companyId, "online_payments")
    const onlineAllowed =
      canUsePayments && Boolean(paymentConfig?.paymentsEnabled) && Boolean(paymentConfig?.canCollect)
    // L185 — le choix d'acompte (virement, aucun) peut écarter le paiement en ligne.
    const mode = await bookingPaymentMode(db, companyId, onlineAllowed ? (paymentConfig?.paymentMode ?? "none") : "none")
    const paymentsReady = mode !== "none"

    // Un paiement en ligne EFFECTIF sera-t-il demandé ? (mode actif + montant ≥
    // minimum Stripe). Si OUI, la SEULE confirmation client/pro proviendra du
    // webhook signé après encaissement : on N'ENVOIE PAS l'email de création
    // (fin du double email). Si NON (tenant hors-ligne, ou montant sous le
    // minimum Stripe non encaissable en ligne), on envoie la confirmation de
    // création classique — comportement historique strictement préservé.
    // Non bloquant : un échec d'email n'invalide jamais la réservation.
    const requiresOnlinePayment = willRequireOnlinePayment({
      paymentsReady,
      mode,
      depositCents: finalDepositCents,
      totalCents: finalTotalCents,
    })
    if (!requiresOnlinePayment) {
      // L185 — acompte par virement/Wero : attente et date limite, AVANT l'e-mail qui les affiche.
      if (finalDepositCents > 0) {
        await startTransferDeposit(db, companyId, result.id, new Date(), appointmentStart(date, startTime, tenant.timezone))
          // Jamais le détail de l'erreur : la requête en échec peut contenir des coordonnées.
          .catch(() => console.error("[acompte] suivi du virement non enregistré", { bookingId: result.id }))
      }
      await sendBookingCreatedEmails(result.id)
      // L123 : notification au pro. Avec paiement en ligne, elle part du webhook
      // à l'encaissement (comme les e-mails). Non bloquante.
      await notifyPushEvent({ kind: "booking_created", companyId, bookingId: result.id }).catch(() => {})
    }

    if (paymentsReady) {
      return { ok: true, reference: result.reference, payUrl: `/reservation/paiement/${result.id}` }
    }

    return { ok: true, reference: result.reference, manageToken }
  } catch (e) {
    console.log("[v0] createBooking error:", e instanceof Error ? e.message : e)
    return { ok: false, error: "Une erreur est survenue. Merci de réessayer.", code: "invalid" }
  }
}
