"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { History, RotateCcw } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { useBookingDraft } from "@/components/booking/use-booking-draft"
import type { OptionRow, PriceMap, ServiceRow, VehicleRow } from "@/components/booking/shared"
import type { TravelResult } from "@/lib/booking/types"
import type { LocationType, PublicLocation } from "@/lib/booking/location-shared"
import { createBookingAction,getQuoteAction, validatePromoCodeAction, type QuotePricing } from "@/app/(site)/reservation/actions"
import type { BookingSuggestion } from "@/lib/booking/promotions-apply"
import { gapPrices,isGapOffDay, parseGapParams, shouldApplyGapPromo } from "@/lib/flow/gaps/rules"
import {
  bookingEstimate,
  formatPriceCompact,
  fromVehicleSelections,
  isV2VehicleComplete,
  joinName,
  newV2Vehicle,
  splitName,
  toSelectionsPayload,
  toVehicleSelections,
  addExtraService,
  isPlateValid,
  needsPlate,
  hasPlaceLeft,
  withMainService,
  selectStepOneService,
  vehicleMainService,
  pricingKey,
  currentPricing,
  canConfirmBooking,
  isPromoUnverified,
  bookingCta,
  type PricingState,
  promoRejectionMessage,
  displayedDurationMin,
  type PaymentPlan,
  type V2Vehicle,
} from "@/lib/booking/v2"
import { BOOKING_V2_STEP_COUNT, StepHeader } from "./step-header"
import { StepService } from "./step-service"
import { StepVehicle } from "./step-vehicle"
import { StepDateTime } from "./step-datetime"
import { StepContact, type AppliedPromoV2, type ContactV2 } from "./step-contact"
import { StickyBar } from "./sticky-bar"
import { SuccessScreen } from "./success-screen"
import {
  TUNNEL_STEP_LABELS,
  tunnelDraftScope,
  tunnelOffersResume,
  tunnelPayPath,
  tunnelResumeStep,
  tunnelRetryStep,
  tunnelStepHint,
  tunnelStepValid,
} from "@/lib/booking-link/tunnel"

export type BookingV2Props = {
  services: ServiceRow[]
  vehicleTypes: VehicleRow[]
  options: OptionRow[]
  priceMap: PriceMap
  depositType: string
  depositValue: number
  roundTrip: boolean
  freeDistanceKm: number
  paymentPlan: PaymentPlan
  maxVehicles: number
  location: PublicLocation
  embed?: boolean
  /** L159 : thème Cleanyzer uniquement — étape 1 en Intérieur / Extérieur et une formule par véhicule. Absent = comportement inchangé. */
  perVehicleService?: boolean
  /** L159 : remise phares affichée comme le serveur (clé de site seule, y compris en widget). */
  headlightDiscount?: boolean
  /**
   * L108 : lien de réservation `/r/<slug>` (tunnel fermé). Prestation déjà choisie,
   * 3 étapes (Véhicule · Coordonnées + lieu · Date + récapitulatif), aucun lien vers le site.
   */
  tunnel?: { slug: string; confirmationText: string; legal?: React.ReactNode; hasCgv?: boolean }
}

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const STEP_COPY = [
  { title: "Choisissez votre prestation", subtitle: "Sélectionnez la formule qui vous convient." },
  { title: "Votre véhicule", subtitle: "Le prix s'ajuste selon le type de véhicule et les options." },
  { title: "Lieu, date et créneau", subtitle: "Seuls les créneaux réellement disponibles sont proposés." },
  { title: "Vos coordonnées", subtitle: "Vérifiez votre récapitulatif puis confirmez." },
]

export function BookingV2(props: BookingV2Props) {
  const { services, vehicleTypes, options, priceMap, paymentPlan, location, embed, tunnel } = props
  // Un seul lieu proposé : il est imposé, aucune question posée au client.
  const forcedLocation: LocationType | null =
    location.workshop && !location.mobile ? "workshop" : location.mobile && !location.workshop ? "client" : null
  const router = useRouter()
  const searchParams = useSearchParams()
  const tenant = searchParams.get("tenant")
  const rootRef = useRef<HTMLDivElement>(null)

  // Prestation pré-choisie (lien depuis une page prestation) ou unique : l'étape 1 est sautée.
  const requested = Number(searchParams.get("service"))
  const initialServiceId = services.some((s) => s.id === requested)
    ? requested
    : services.length === 1
      ? services[0].id
      : null

  // L152 : lien d'une offre « jour creux » (véhicule, jour et code déjà remplis) ; tout paramètre invalide est ignoré.
  const [gap] = useState(() =>
    parseGapParams((k) => searchParams.get(k), {
      serviceIds: services.map((s) => s.id),
      vehicleTypeIds: vehicleTypes.map((t) => t.id),
      today: new Date().toLocaleDateString("en-CA"),
    }),
  )
  const [step, setStep] = useState(initialServiceId != null ? 1 : 0)
  const [serviceId, setServiceId] = useState<number | null>(initialServiceId)
  const [vehicles, setVehicles] = useState<V2Vehicle[]>(() => {
    const first = newV2Vehicle(vehicleTypes)
    return [initialServiceId != null && gap.vehicleTypeId != null ? { ...first, vehicleTypeId: gap.vehicleTypeId } : first]
  })
  const [date, setDate] = useState<string | null>(initialServiceId != null ? (gap.date ?? null) : null)
  const [startTime, setStartTime] = useState<string | null>(null)
  const [locationType, setLocationType] = useState<LocationType | null>(forcedLocation)
  const [address, setAddress] = useState("")
  const [travel, setTravel] = useState<TravelResult | null>(null)
  const [contact, setContact] = useState<ContactV2>({ firstName: "", lastName: "", email: "", phone: "", notes: "" })
  const [promoInput, setPromoInput] = useState(gap.promo ?? "")
  const autoPromo = useRef(gap.promo != null)
  // Incrémenté à chaque changement du panier : une réponse serveur partie avant est ignorée.
  const cartVersion = useRef(0)
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoV2 | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoLoading, setPromoLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successRef, setSuccessRef] = useState<string | null>(null)
  // L185 : jeton de la réservation créée ici (coordonnées de virement), jamais mis dans le brouillon.
  const [successToken, setSuccessToken] = useState<string | undefined>(undefined)
  // L22 : montants calculés par le SERVEUR (identiques à la réservation) et suggestions.
  const [pricingState, setPricingState] = useState<PricingState<QuotePricing>>(null)
  const [pricingRetry, setPricingRetry] = useState(0)
  const [suggestions, setSuggestions] = useState<BookingSuggestion[]>([])
  const quoteRequest = useRef(0)

  // Brouillon : même mécanisme (clé tenant, session/24 h sur consentement) que le tunnel historique.
  // L108 : sur /r, brouillon séparé par slug (le domaine racine porte tous les tenants).
  const { restored, hydrated, remember, setRemember, save, markPendingPayment, clear } = useBookingDraft(
    tunnel ? tunnelDraftScope(tunnel.slug) : tenant,
  )
  const [restoreResolved, setRestoreResolved] = useState(false)
  // L108 : en tunnel, un brouillon d'une autre prestation n'est pas proposé.
  const offeredDraft = restored && (!tunnel || tunnelOffersResume(restored, initialServiceId)) ? restored : null
  // L108 : incrémenté après un « créneau pris » pour recharger les disponibilités du tunnel.
  const [slotsReload, setSlotsReload] = useState(0)

  useEffect(() => {
    // L108 : un brouillon à paiement en attente/payé n'est jamais repris sur /r : effacé à l'ouverture.
    if (hydrated && tunnel && restored?.pendingPayment) clear()
    if (hydrated && !offeredDraft) setRestoreResolved(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, offeredDraft])

  function draftState() {
    return {
      step,
      vehicles: toVehicleSelections(vehicles, serviceId),
      date,
      startTime,
      contact: { name: joinName(contact.firstName, contact.lastName), email: contact.email, phone: contact.phone, address, notes: contact.notes },
      promoInput,
    }
  }

  useEffect(() => {
    if (!hydrated || !restoreResolved || successRef || restored?.pendingPayment) return
    save(draftState())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, restoreResolved, successRef, restored, save, step, serviceId, vehicles, date, startTime, contact, address, promoInput])

  function applyRestore() {
    if (!restored) return
    if (restored.pendingPayment) {
      router.push(withTenant(restored.pendingPayment.payPath, tenant))
      return
    }
    const r = fromVehicleSelections(restored.vehicles)
    if (r.serviceId != null && services.some((s) => s.id === r.serviceId)) setServiceId(r.serviceId)
    if (r.vehicles.length > 0) setVehicles(r.vehicles)
    setDate(restored.date)
    setStartTime(restored.startTime)
    const { firstName, lastName } = splitName(restored.contact.name)
    setContact({ firstName, lastName, email: restored.contact.email, phone: restored.contact.phone, notes: restored.contact.notes })
    setAddress(restored.contact.address)
    setPromoInput(restored.promoInput)
    if (tunnel) {
      setTravel(null) // L'adresse restaurée est à revérifier.
      setStep(tunnelResumeStep(restored.step, atWorkshop))
    } else {
      setStep(Math.min(Math.max(restored.step, 0), BOOKING_V2_STEP_COUNT - 1))
    }
    setRestoreResolved(true)
  }

  function discardRestore() {
    clear()
    setRestoreResolved(true)
  }

  const estimate = bookingEstimate(vehicles, serviceId, services, options, priceMap, !!props.headlightDiscount)
  const atWorkshop = locationType === "workshop"
  const travelFeeCents = !atWorkshop && travel?.ok ? travel.feeCents : 0
  const locationReady = atWorkshop || (locationType === "client" && Boolean(travel?.ok))
  // L152 : autre jour que celui de l'offre → ni remise, ni code envoyé (rétablis si le client revient au bon jour).
  const offDay = isGapOffDay(gap, appliedPromo?.code, date)
  const activePromo = offDay ? null : appliedPromo
  const offerDayLabel = gap.date
    ? new Date(`${gap.date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    : ""
  const discountCents = activePromo?.discountCents ?? 0
  const quoteAddress = !atWorkshop && travel?.ok ? address : undefined
  // Prix serveur retenu seulement s'il a été calculé pour le panier affiché (jamais une réponse périmée).
  const priceKey = pricingKey(toSelectionsPayload(vehicles, serviceId), quoteAddress, activePromo?.code)
  const pricing = currentPricing(pricingState, priceKey)
  const serverPricing = step === 3 && pricing.status === "ok" ? pricing.pricing : null
  // Total annoncé : celui du serveur dès qu'il est connu (offres + code + déplacement).
  const totalCents = serverPricing ? serverPricing.totalCents : Math.max(0, estimate.priceCents + travelFeeCents - discountCents)

  const contactValid = Boolean(
    contact.firstName.trim() && contact.lastName.trim() && emailRe.test(contact.email.trim()) && contact.phone.trim(),
  )
  const hasSlot = Boolean(date && startTime)
  const tunnelValid = tunnel
    ? tunnelStepValid({
        vehiclesComplete: vehicles.length > 0 && vehicles.every((v) => isV2VehicleComplete(v, serviceId)),
        contactValid,
        locationReady,
        hasSlot,
        canConfirm: canConfirmBooking(contactValid, pricing),
      })
    : null
  const stepValid = tunnelValid ?? [
    serviceId != null,
    vehicles.length > 0 && vehicles.every((v) => isV2VehicleComplete(v, serviceId)),
    Boolean(date && startTime && locationReady),
    canConfirmBooking(contactValid, pricing),
  ]
  const tunnelHint = tunnel
    ? tunnelStepHint({
        contactValid,
        locationType,
        locationReady,
        hasSlot,
        pricingIssue: pricing.status === "error" || isPromoUnverified(pricing),
      })
    : null
  if (tunnelHint && vehicles.some((v) => needsPlate(v, vehicleMainService(v, serviceId)) &&!isPlateValid(v.plate))) {
    tunnelHint[1] = "Indiquez l'immatriculation des véhicules à plusieurs prestations."
  }
  const stepHint = tunnelHint ?? [
    null,
    vehicles.some((v) => needsPlate(v, vehicleMainService(v, serviceId)) && !isPlateValid(v.plate))
      ? "Indiquez l'immatriculation des véhicules à plusieurs prestations."
      : "Renseignez le type, la marque et le modèle.",
    locationType === null
      ? "Choisissez où réaliser la prestation."
      : !locationReady
        ? "Vérifiez votre adresse d'intervention."
        : "Choisissez un créneau.",
    !contactValid
      ? "Complétez vos coordonnées."
      : pricing.status === "error" || isPromoUnverified(pricing)
        ? "Le prix n'a pas pu être vérifié."
        : "Calcul du prix en cours…",
  ]

  function goTo(next: number) {
    setError(null)
    setStep(next)
    rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  // Toute modification de la composition change la durée et l'assiette : créneau et promo sont revalidés.
  function invalidateSelection() {
    cartVersion.current++
    setStartTime(null)
    setAppliedPromo(null)
    setPromoError(null)
  }

  // L159 : à l'étape 1, la formule cochée est celle réellement réservée pour le véhicule 1.
  const stepOneServiceId = props.perVehicleService && vehicles[0] ? vehicleMainService(vehicles[0], serviceId) : serviceId

  function selectService(id: number) {
    if (id !== stepOneServiceId) {
      if (props.perVehicleService) {
        const next = selectStepOneService(vehicles, serviceId, id)
        setServiceId(next.serviceId)
        setVehicles(next.vehicles)
      } else {
        setServiceId(id)
        // La nouvelle prestation principale ne reste jamais aussi « ajoutée » (pas de doublon affiché).
        setVehicles((vs) => withMainService(vs, id))
      }
      invalidateSelection()
    }
    goTo(1)
  }

  function selectionsPayload() {
    // Une ligne par prestation ; les lignes d'un véhicule partagent son identité (regroupement serveur).
    return toSelectionsPayload(vehicles, serviceId)
  }

  // Aperçu serveur (étapes véhicule et récapitulatif) : montant réel, explications, suggestions.
  const vehiclesComplete = vehicles.length > 0 && vehicles.every((v) => isV2VehicleComplete(v, serviceId))
  // L152 : le code du lien est (ré)appliqué, revalidé par le serveur, après chaque changement du panier.
  useEffect(() => {
    if (serviceId == null || !shouldApplyGapPromo({ auto: autoPromo.current, applied: appliedPromo != null, vehicleTypeIds: vehicles.map((v) => v.vehicleTypeId), code: promoInput })) return
    const t = setTimeout(() => void applyPromo(), 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, vehicles, promoInput, appliedPromo])
  const offerPrices = gapPrices(estimate.priceCents, discountCents)
  useEffect(() => {
    if (serviceId == null || !vehiclesComplete || (step !== 1 && step !== 3)) return
    const id = ++quoteRequest.current
    const key = priceKey
    const t = setTimeout(() => {
      getQuoteAction(toSelectionsPayload(vehicles, serviceId), quoteAddress, step === 3 ? activePromo?.code : undefined)
        .then((r) => {
          if (id !== quoteRequest.current) return
          if (step === 3) setPricingState({ key, status: "ok", pricing: r.pricing })
          // L108 : une prestation masquée du lien n'y est jamais suggérée.
          const sgs = tunnel
            ? r.suggestions.filter((sg) => sg.add?.type !== "service" || services.some((s) => s.id === sg.add?.id))
            : r.suggestions
          setSuggestions(step === 1 ? sgs : [])
        })
        .catch(() => {
          if (id === quoteRequest.current) {
            if (step === 3) setPricingState({ key, status: "error" })
            setSuggestions([])
          }
        })
    }, 350)
    return () => clearTimeout(t)
  }, [step, serviceId, vehicles, vehiclesComplete, quoteAddress, appliedPromo, priceKey, pricingRetry])

  function acceptSuggestion(sg: BookingSuggestion) {
    if (!sg.add) return
    const target = vehicles.find((v) => v.uid === sg.vehicleUid) ?? vehicles[0]
    if (!target) return
    const add = sg.add
    // Capacité : une prestation ajoutée occupe une place (comme au serveur).
    if (add.type === "service" && !hasPlaceLeft(vehicles, serviceId, props.maxVehicles)) return
    setVehicles(
      vehicles.map((v) =>
        v.uid !== target.uid
          ? v
          : add.type === "service"
            ? addExtraService(v, add.id, vehicleMainService(v, serviceId))
            : v.optionIds.includes(add.id)
              ? v
              : { ...v, optionIds: [...v.optionIds, add.id] },
      ),
    )
    invalidateSelection()
  }

  async function applyPromo() {
    const code = promoInput.trim()
    if (!code || serviceId == null) return
    setPromoLoading(true)
    setPromoError(null)
    const version = cartVersion.current
    try {
      const res = await validatePromoCodeAction({ selections: selectionsPayload(), code })
      if (version !== cartVersion.current) return
      if (res.ok) {
        setAppliedPromo({ code: res.code, discountType: res.discountType, discountValue: res.discountValue, discountCents: res.discountCents })
      } else {
        setAppliedPromo(null)
        setPromoError(promoRejectionMessage(res.reason))
      }
    } catch {
      setAppliedPromo(null)
      setPromoError("Code promo invalide ou indisponible.")
    } finally {
      setPromoLoading(false)
    }
  }

  async function submit() {
    // Jamais de confirmation sur une estimation locale : prix serveur du panier affiché exigé.
    if (!date || !startTime || serviceId == null || !canConfirmBooking(contactValid, pricing)) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await createBookingAction({
        selections: selectionsPayload(),
        date,
        startTime,
        customer: {
          name: joinName(contact.firstName, contact.lastName),
          email: contact.email.trim(),
          phone: contact.phone.trim(),
        },
        address: atWorkshop ? "" : address,
        locationType: locationType ?? undefined,
        notes: contact.notes,
        promoCode: activePromo?.code,
        // L100 — campagne pub : code lu dans l'adresse au moment de l'envoi (jamais stocké).
        campaignCode: searchParams.get("utm_campaign") ?? undefined,
      })
      if (!res.ok) {
        setError(res.error)
        if (tunnel) {
          // L108 : créneau pris → étape 3 ; adresse hors zone → étape 2 ; sinon on reste.
          const retry = tunnelRetryStep(res.code)
          if (res.code === "slot_taken") {
            setStartTime(null)
            setSlotsReload((n) => n + 1)
          }
          if (res.code === "out_of_range") setTravel(null)
          if (retry != null) goTo(retry)
          // goTo efface l'erreur : on la repose pour que le client sache pourquoi.
          setError(res.error)
        } else if (res.code === "slot_taken") {
          setStartTime(null)
          goTo(2)
        } else if (res.code === "out_of_range") {
          setTravel(null)
          goTo(2)
        }
        return
      }
      if (res.payUrl) {
        // La réservation existe : on garde un brouillon « paiement en attente » (reprise sans doublon).
        // L108 : en tunnel, le paiement reste sous /r/<slug>/paiement/….
        const payPath =
          (tunnel && tunnelPayPath(tunnel.slug, res.payUrl, res.reference)) ||
          `${res.payUrl}?ref=${encodeURIComponent(res.reference)}`
        markPendingPayment(draftState(), { reference: res.reference, payPath })
        router.push(withTenant(payPath, tenant))
        return
      }
      clear()
      setSuccessToken(res.manageToken)
      setSuccessRef(res.reference)
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    } catch {
      setError("Une erreur est survenue. Merci de réessayer.")
    } finally {
      setSubmitting(false)
    }
  }

  if (successRef) {
    return (
      <div ref={rootRef} className="mx-auto w-full max-w-lg scroll-mt-24 px-4 pb-12">
        <SuccessScreen
          reference={successRef}
          token={successToken}
          tenant={tenant}
          tunnel={tunnel ? { slug: tunnel.slug, confirmationText: tunnel.confirmationText } : undefined}
        />
      </div>
    )
  }

  // L108 : mêmes composants, découpés autrement pour les 3 étapes du tunnel.
  const tunnelDateTimeProps = {
    date,
    startTime,
    durationMin: estimate.durationMin,
    vehicleCount: selectionsPayload().length,
    onSelectSlot: (d: string, t: string) => {
      setDate(d)
      setStartTime(t)
    },
    location,
    locationType,
    onLocationType: setLocationType,
    address,
    onAddress: setAddress,
    travel,
    onTravel: setTravel,
    roundTrip: props.roundTrip,
    freeDistanceKm: props.freeDistanceKm,
  }
  const tunnelContactProps = {
    contact,
    onContact: setContact,
    serviceId,
    vehicles,
    services,
    vehicleTypes,
    options,
    priceMap,
    date,
    startTime,
    address: atWorkshop ? `À l'atelier — ${location.workshopAddress ?? ""}` : travel?.ok ? travel.address : address,
    atWorkshop,
    travelFeeCents,
    durationMin: displayedDurationMin(serverPricing?.totalDurationMin, estimate.durationMin),
    subtotalCents: estimate.priceCents,
    totalCents,
    serverPricing,
    paymentPlan,
    depositType: props.depositType,
    depositValue: props.depositValue,
    promo: {
      input: promoInput,
      onInput: setPromoInput,
      applied: appliedPromo,
      error: promoError,
      loading: promoLoading,
      onApply: applyPromo,
      onClear: () => {
        setAppliedPromo(null)
        setPromoInput("")
        setPromoError(null)
      },
    },
    remember,
    onRemember: setRemember,
    error,
    perVehicleService: props.perVehicleService,
    headlightDiscount: props.headlightDiscount,
  }

  const online = paymentPlan === "online_full" || paymentPlan === "online_deposit" || paymentPlan === "choice"
  const cta = bookingCta({ step, stepValid: stepValid[step], contactValid, pricing, online })

  return (
    <div ref={rootRef} className={embed ? "w-full scroll-mt-4" : "w-full scroll-mt-24 pb-36"}>
      <div className={`mx-auto w-full max-w-lg px-4${props.perVehicleService && step === 1 && vehicles.length > 1 ? " lg:max-w-4xl" : ""}`}>
        {hydrated && offeredDraft && !restoreResolved && (
          <div role="region" aria-label="Réservation en cours" className="mb-5 rounded-2xl border border-primary/40 bg-primary/10 p-4">
            <p className="text-sm font-semibold text-foreground">
              {offeredDraft.pendingPayment ? "Finaliser le paiement de votre réservation ?" : "Reprendre votre réservation ?"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {offeredDraft.pendingPayment
                ? "Votre réservation est créée mais le paiement n'a pas été finalisé. Aucun doublon ne sera créé."
                : "Nous avons retrouvé une réservation commencée. Prix, code promo et créneau seront revérifiés."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={applyRestore}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <History className="size-4" aria-hidden="true" />
                {offeredDraft.pendingPayment ? "Reprendre le paiement" : "Reprendre"}
              </button>
              <button
                type="button"
                onClick={discardRestore}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Recommencer
              </button>
            </div>
          </div>
        )}

        {tunnel ? (
          <StepHeader
            step={step - 1}
            title={step === 2 ? "Vos coordonnées" : undefined}
            onBack={step > 1 ? () => goTo(step - 1) : undefined}
            labels={TUNNEL_STEP_LABELS}
          />
        ) : (
        <StepHeader
          step={step}
          badge={`ÉTAPE ${step + 1} SUR ${BOOKING_V2_STEP_COUNT}`}
          title={step === 2 && forcedLocation === "workshop" ? "Date et créneau" : STEP_COPY[step].title}
          subtitle={STEP_COPY[step].subtitle}
          onBack={step > 0 ? () => goTo(step - 1) : undefined}
        />
        )}

        {tunnel && step === 2 && (
          <>
            <StepContact {...tunnelContactProps} part="contact" />
            <div className="mt-6">
              <StepDateTime {...tunnelDateTimeProps} part="place" />
            </div>
          </>
        )}

        {tunnel && step === 3 && (
          <>
            <StepDateTime {...tunnelDateTimeProps} part="slots" reloadKey={slotsReload} />
            <StepContact {...tunnelContactProps} part="recap" legal={tunnel.legal} cgvAvailable={tunnel.hasCgv} />
          </>
        )}

        {step === 0 && (
          <StepService
            groupByKind={props.perVehicleService}
            services={services}
            vehicleTypes={vehicleTypes}
            priceMap={priceMap}
            selectedId={stepOneServiceId}
            onSelect={selectService}
          />
        )}

        {offDay ? (
          <p role="status" className="mb-3 rounded-xl border border-border bg-muted p-3 text-sm text-foreground">
            Cette offre est valable uniquement le {offerDayLabel}.
          </p>
        ) : null}

        {step >= 1 && activePromo && activePromo.code === gap.promo && gap.date ? (
          <p role="note" className="mb-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm text-foreground">
            <b>Votre prestation habituelle{discountCents > 0 ? `, −${discountCents % 100 ? (discountCents / 100).toFixed(2).replace(".", ",") : discountCents / 100} €` : ""}</b>
            <br />
            {offerPrices ? (
              <>
                {services.find((s) => s.id === (vehicles[0]?.serviceId ?? serviceId))?.name} · {vehicles[0]?.model?.trim() || vehicleTypes.find((t) => t.id === vehicles[0]?.vehicleTypeId)?.name}{" "}
                <s>{formatPriceCompact(offerPrices.beforeCents)}</s> <b>{formatPriceCompact(offerPrices.afterCents)}</b>
                <br />
              </>
            ) : null}
            Offre personnelle valable le {offerDayLabel}.
          </p>
        ) : null}

        {step === 1 && (
          <StepVehicle
            perVehicleService={props.perVehicleService}
            headlightDiscount={props.headlightDiscount}
            vehicles={vehicles}
            vehicleTypes={vehicleTypes}
            options={options}
            services={services}
            priceMap={priceMap}
            serviceId={serviceId}
            suggestions={suggestions}
            onSuggestion={acceptSuggestion}
            maxVehicles={props.maxVehicles}
            onChange={(v) => {
              setVehicles(v)
              invalidateSelection()
            }}
          />
        )}

        {!tunnel && step === 2 && (
          <StepDateTime
            date={date}
            startTime={startTime}
            durationMin={estimate.durationMin}
            // Capacité journalière inchangée (L22) : une prestation = une place, comme à la réservation.
            vehicleCount={selectionsPayload().length}
            onSelectSlot={(d, t) => {
              setDate(d)
              setStartTime(t)
            }}
            location={location}
            locationType={locationType}
            onLocationType={setLocationType}
            address={address}
            onAddress={setAddress}
            travel={travel}
            onTravel={setTravel}
            roundTrip={props.roundTrip}
            freeDistanceKm={props.freeDistanceKm}
          />
        )}

        {!tunnel && step === 3 && (
          <StepContact
            contact={contact}
            onContact={setContact}
            serviceId={serviceId}
            vehicles={vehicles}
            services={services}
            vehicleTypes={vehicleTypes}
            options={options}
            priceMap={priceMap}
            date={date}
            startTime={startTime}
            address={atWorkshop ? `À l'atelier — ${location.workshopAddress ?? ""}` : travel?.ok ? travel.address : address}
            atWorkshop={atWorkshop}
            travelFeeCents={travelFeeCents}
            durationMin={displayedDurationMin(serverPricing?.totalDurationMin, estimate.durationMin)}
            subtotalCents={estimate.priceCents}
            totalCents={totalCents}
            serverPricing={serverPricing}
            paymentPlan={paymentPlan}
            depositType={props.depositType}
            depositValue={props.depositValue}
            promo={{
              input: promoInput,
              onInput: (value: string) => {
                autoPromo.current = false
                setPromoInput(value)
              },
              applied: activePromo,
              error: offDay ? `Cette offre est valable uniquement le ${offerDayLabel}.` : promoError,
              loading: promoLoading,
              onApply: applyPromo,
              onClear: () => {
                autoPromo.current = false
                setAppliedPromo(null)
                setPromoInput("")
                setPromoError(null)
              },
            }}
            remember={remember}
            onRemember={setRemember}
            error={error}
            perVehicleService={props.perVehicleService}
            headlightDiscount={props.headlightDiscount}
          />
        )}

        {step < 3 && error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      {step > 0 && (
        <StickyBar
          embed={embed}
          priceCents={step >= 2 ? totalCents : estimate.priceCents}
          durationMin={step === 3 ? displayedDurationMin(serverPricing?.totalDurationMin, estimate.durationMin) : estimate.durationMin}
          priceLabel={serverPricing ? "Total" : "Total estimé"}
          ctaLabel={cta.label}
          disabled={cta.disabled}
          loading={submitting}
          hint={stepHint[step]}
          onCta={() => {
            if (cta.action === "retry") {
              setPricingState(null)
              setPricingRetry((n) => n + 1)
            } else if (cta.action === "submit") submit()
            else goTo(step + 1)
          }}
        />
      )}
    </div>
  )
}
