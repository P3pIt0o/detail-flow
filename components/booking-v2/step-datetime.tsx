"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { AlertCircle, Car, CheckCircle2, ChevronLeft, ChevronRight, Loader2, MapPin, Store } from "lucide-react"
import { DEFAULT_LOCATION_LABELS, type LocationType, type PublicLocation } from "@/lib/booking/location-shared"
import { cn } from "@/lib/utils"
import { formatKm } from "@/lib/format"
import { dateWindow, formatNextAvailability, formatPriceCompact, formatSlotLabel, groupSlots, nextOffset, prevOffset, windowOffsetFor } from "@/lib/booking/v2"
import { computeTravelAction, findFirstAvailableDateAction, getAdvisedSlotsAction, getAvailabilityRangeAction } from "@/app/(site)/reservation/actions"
import { SEARCH_RATE_LIMITED_MESSAGE } from "@/lib/booking/first-available"
import { TRAVEL_ERRORS } from "@/components/booking/step-contact"
import type { TravelResult } from "@/lib/booking/types"
import { SectionLabel, bv2InputClass, bv2LabelClass } from "./step-header"

const WINDOW_DAYS = 14

const REASON_LABELS: Record<string, string> = {
  closed: "Fermé",
  time_off: "Congés",
  full: "Complet",
  past: "Indisponible",
  no_duration: "Indisponible",
}

const weekdayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short" })
const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "short" })

function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map((n) => Number.parseInt(n, 10))
  return new Date(y, m - 1, d)
}

function stripDot(s: string): string {
  return s.replace(/\.$/, "")
}

function LocationOption({
  selected,
  onSelect,
  icon,
  title,
  text,
}: {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  title: string
  text: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-28 flex-col items-start gap-2 rounded-2xl border p-3.5 text-left transition-colors",
        selected ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/50",
      )}
    >
      <span className={cn("flex size-9 items-center justify-center rounded-lg", selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
        {icon}
      </span>
      <span className="text-[15px] font-semibold leading-tight text-foreground">{title}</span>
      <span className="text-[13px] leading-snug text-muted-foreground">{text}</span>
    </button>
  )
}

type Props = {
  date: string | null
  startTime: string | null
  durationMin: number
  vehicleCount: number
  /** L94 : prestations du panier, pour n'afficher que les créneaux d'un collaborateur compétent. */
  serviceIds?: number[]
  onSelectSlot: (date: string, time: string) => void
  location: PublicLocation
  locationType: LocationType | null
  onLocationType: (type: LocationType) => void
  address: string
  onAddress: (address: string) => void
  travel: TravelResult | null
  onTravel: (travel: TravelResult | null) => void
  roundTrip: boolean
  freeDistanceKm: number
  /** L108 : « place » = lieu et adresse seuls ; « slots » = date et créneau seuls ; « all » par défaut. */
  part?: "all" | "place" | "slots"
  /** L108 : incrémenté par le tunnel après un créneau pris, pour recharger les disponibilités. */
  reloadKey?: number
}

export function StepDateTime({
  date,
  startTime,
  durationMin,
  vehicleCount,
  serviceIds,
  onSelectSlot,
  location,
  locationType,
  onLocationType,
  address,
  onAddress,
  travel,
  onTravel,
  roundTrip,
  freeDistanceKm,
  part = "all",
  reloadKey = 0,
}: Props) {
  const showPlace = part !== "slots"
  const showSlots = part !== "place"
  const [offset, setOffset] = useState(0)
  const [pickedDate, setPickedDate] = useState<string | null>(date)
  const [calculating, setCalculating] = useState(false)
  const serviceKey = (serviceIds ?? []).join(",")
  const paramsKey = `${durationMin}|${vehicleCount}|${reloadKey}`
  const [searchedKey, setSearchedKey] = useState<string | null>(null)
  const [searchFailed, setSearchFailed] = useState(false)
  const [nextDate, setNextDate] = useState<string | null>(null)
  const [skippedForNotice, setSkippedForNotice] = useState(false)
  // L84 : recherche refusée par la limite anti-abus (jamais confondue avec « aucune disponibilité »).
  const [refused, setRefused] = useState(false)
  // Identifiant de cette ouverture de l'étape, placé dans la clé SWR : chaque ouverture a sa propre recherche.
  const [openId] = useState(() => Math.random().toString(36).slice(2))
  const searchDone = searchedKey === paramsKey

  const dates = dateWindow(new Date(), offset, WINDOW_DAYS)
  const { data, error, isLoading } = useSWR(
    showSlots && durationMin > 0 ? ["bv2-availability", dates[0], durationMin, vehicleCount, reloadKey, serviceKey] : null,
    () => getAvailabilityRangeAction(dates, durationMin, vehicleCount, serviceIds),
    { revalidateOnFocus: false, keepPreviousData: false },
  )

  const byDate = new Map((data ?? []).map((d) => [d.date, d]))
  const firstAvailable = data?.find((d) => d.available && d.slots.length > 0)?.date ?? null

  // L73 : fenêtre initiale vide → une seule recherche serveur (plafond 180 j) par ouverture.
  const needsSearch = showSlots && !searchDone && offset === 0 && durationMin > 0 && !isLoading && !error && data !== undefined && !firstAvailable
  const { data: found, error: searchError } = useSWR(
    // Sans `openId`, SWR ne relance pas une recherche encore en vol et peut resservir un ancien refus.
    needsSearch ? ["bv2-first-available", openId, durationMin, vehicleCount, reloadKey, serviceKey] : null,
    () => findFirstAvailableDateAction(durationMin, vehicleCount, serviceIds),
    { revalidateOnFocus: false },
  )
  useEffect(() => {
    // Durée ou nombre de véhicules modifié : l'ancien résultat n'est plus valable.
    setNextDate(null)
    setSearchFailed(false)
    setRefused(false)
    setSkippedForNotice(false)
  }, [paramsKey])
  useEffect(() => {
    if (!needsSearch || (found === undefined && !searchError)) return
    const result = searchError ? null : (found ?? null)
    setSearchedKey(paramsKey)
    setSearchFailed(Boolean(searchError))
    if (result && typeof result === "object") {
      setRefused(true)
      return
    }
    setRefused(false)
    if (result) {
      // L160 : le préavis couvre la fenêtre quittée → la ligne « Réservable à partir du » reste après le saut.
      setSkippedForNotice(Boolean(data?.some((d) => d.tooSoon)))
      setOffset(windowOffsetFor(new Date(), result))
      setPickedDate(result)
      setNextDate(result)
    }
  }, [needsSearch, found, searchError, paramsKey])
  const searching = needsSearch && found === undefined && !searchError
  const nothingFound = searchDone && !searchFailed && !nextDate && !firstAvailable && !isLoading && !error && !refused
  // Date affichée : choix explicite si visible dans la fenêtre, sinon 1re date disponible (clic évité).
  // L108 : après un rechargement, une date vidée de ses créneaux laisse place à la suivante.
  const activeDate =
    pickedDate && byDate.has(pickedDate) && (reloadKey === 0 || byDate.get(pickedDate)?.slots.length) ? pickedDate : firstAvailable
  const activeDay = activeDate ? byDate.get(activeDate) : undefined
  const { morning, afternoon } = groupSlots(activeDay?.slots ?? [])

  // L131 : créneaux conseillés (rendez-vous déjà prévu dans le secteur), chez le client avec adresse validée.
  const adviceOn = showSlots && locationType === "client" && Boolean(travel?.ok) && Boolean(activeDate) && Boolean(activeDay?.slots.length)
  const { data: advisedRaw } = useSWR(
    adviceOn ? ["bv2-advised", travel?.address ?? address, activeDate, durationMin, vehicleCount, reloadKey, serviceKey] : null,
    () => getAdvisedSlotsAction(travel?.address ?? address, activeDate as string, durationMin, vehicleCount, serviceIds),
    { revalidateOnFocus: false },
  )
  const advised = adviceOn ? (advisedRaw ?? []).filter((s) => activeDay?.slots.includes(s)) : []

  async function checkAddress() {
    if (address.trim().length < 5 || calculating) return
    setCalculating(true)
    try {
      onTravel(await computeTravelAction(address))
    } catch {
      onTravel({
        ok: false,
        error: "route_failed",
        address,
        lat: null,
        lng: null,
        distanceKm: 0,
        billedDistanceKm: 0,
        feeCents: 0,
      })
    } finally {
      setCalculating(false)
    }
  }

  function renderSlots(label: string, slots: string[]) {
    if (slots.length === 0 || !activeDate) return null
    return (
      <>
        <SectionLabel>{label}</SectionLabel>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {slots.map((s) => {
            const selected = date === activeDate && startTime === s
            return (
              <button
                key={s}
                type="button"
                onClick={() => onSelectSlot(activeDate, s)}
                aria-pressed={selected}
                className={cn(
                  "min-h-11 rounded-lg border text-sm font-semibold transition-colors",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:border-primary/50",
                )}
              >
                {formatSlotLabel(s)}
              </button>
            )
          })}
        </div>
      </>
    )
  }

  const offersChoice = location.mobile && location.workshop
  const labels = location.labels ?? DEFAULT_LOCATION_LABELS

  return (
    <div>
      {/* Choix du lieu : uniquement si le professionnel propose les deux. */}
      {showPlace && offersChoice && (
        <>
          <SectionLabel className="mt-0">OÙ SOUHAITEZ-VOUS RÉALISER LA PRESTATION ?</SectionLabel>
          <div role="radiogroup" aria-label="Lieu de la prestation" className="grid grid-cols-2 gap-2">
            <LocationOption
              selected={locationType === "client"}
              onSelect={() => onLocationType("client")}
              icon={<Car className="size-5" aria-hidden="true" />}
              title={labels.client.title}
              text={labels.client.text}
            />
            <LocationOption
              selected={locationType === "workshop"}
              onSelect={() => onLocationType("workshop")}
              icon={<Store className="size-5" aria-hidden="true" />}
              title={labels.workshop.title}
              text={labels.workshop.text}
            />
          </div>
        </>
      )}

      {showPlace && locationType === "workshop" && location.workshopAddress && (
        <>
          <SectionLabel className={offersChoice ? undefined : "mt-0"}>ADRESSE DE L&apos;ATELIER</SectionLabel>
          <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
            <MapPin className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold leading-snug text-foreground">{location.workshopAddress}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">Aucun frais de déplacement.</p>
            </div>
          </div>
        </>
      )}

      {showPlace && locationType === "client" && (
        <>
      {/* Lieu : le moteur facture le déplacement depuis l'adresse d'intervention (obligatoire). */}
      <SectionLabel className={offersChoice ? undefined : "mt-0"}>
        {offersChoice ? "VOTRE ADRESSE" : "LIEU D'INTERVENTION"}
      </SectionLabel>
      <div className="rounded-2xl border border-border bg-card p-4">
        <label htmlFor="bv2-address" className={bv2LabelClass}>
          Adresse complète
        </label>
        <div className="flex gap-2">
          <input
            id="bv2-address"
            value={address}
            onChange={(e) => {
              onAddress(e.target.value)
              onTravel(null)
            }}
            onBlur={() => {
              if (!travel) checkAddress()
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                checkAddress()
              }
            }}
            placeholder="N°, rue, code postal, ville"
            autoComplete="street-address"
            required
            className={cn(bv2InputClass, "bg-background")}
          />
          <button
            type="button"
            onClick={checkAddress}
            disabled={calculating || address.trim().length < 5}
            aria-label="Vérifier l'adresse"
            className="flex min-w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:border-primary/50 disabled:opacity-40"
          >
            {calculating ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <MapPin className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div aria-live="polite">
          {travel && !travel.ok && (
            <p className="mt-2.5 flex items-start gap-2 text-[13px] leading-relaxed text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {travel.error ? TRAVEL_ERRORS[travel.error] : "Calcul impossible."}
            </p>
          )}
          {travel?.ok && (
            <div className="mt-2.5 flex items-center justify-between gap-3 text-[13px]">
              <span className="inline-flex items-center gap-1.5 text-success">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                Zone couverte · {formatKm(travel.distanceKm)}
              </span>
              <span className="font-semibold text-foreground">
                {travel.feeCents === 0 ? "Déplacement offert" : `+${formatPriceCompact(travel.feeCents)} déplacement`}
              </span>
            </div>
          )}
          {!travel && freeDistanceKm > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Déplacement offert jusqu&apos;à {formatKm(freeDistanceKm)}
              {roundTrip ? " (facturé aller-retour au-delà)" : ""}.
            </p>
          )}
        </div>
      </div>
        </>
      )}

      {showSlots && (
        <>
      <div className={cn("flex items-center justify-between", part === "slots" ? "mt-0" : "mt-5")}>
        <SectionLabel className="my-0">DATE</SectionLabel>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setOffset(prevOffset)}
            disabled={offset === 0}
            aria-label="Dates précédentes"
            className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setOffset(nextOffset)}
            disabled={offset >= 180}
            aria-label="Dates suivantes"
            className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {nextDate && pickedDate === nextDate && (
        <p className="mt-2 text-sm font-medium text-foreground">{formatNextAvailability(nextDate)}</p>
      )}

      <div className="-mx-4 mt-2.5 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {dates.map((key) => {
          const day = byDate.get(key)
          const d = parseKey(key)
          const available = Boolean(day?.available && day.slots.length > 0)
          const selected = key === activeDate
          return (
            <button
              key={key}
              type="button"
              disabled={!available}
              onClick={() => setPickedDate(key)}
              aria-pressed={selected}
              aria-label={d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
              className={cn(
                "flex w-16 shrink-0 snap-start flex-col items-center rounded-xl border px-1 py-2.5 transition-colors",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : available
                    ? "border-border bg-card text-foreground hover:border-primary/50"
                    : "border-border bg-card text-muted-foreground opacity-50",
              )}
            >
              <span className="text-[11px] font-medium capitalize">{stripDot(weekdayFmt.format(d))}</span>
              <span className="text-lg font-bold leading-tight">{d.getDate()}</span>
              <span className="text-[11px]">
                {isLoading || !day
                  ? stripDot(monthFmt.format(d))
                  : available
                    ? stripDot(monthFmt.format(d))
                    : (day.publicLabel ?? (day.tooSoon ? "Trop proche" : (REASON_LABELS[day.reason ?? "full"] ?? "Complet")))}
              </span>
            </button>
          )
        })}
      </div>

      {firstAvailable && (data?.some((d) => d.tooSoon) || (skippedForNotice && firstAvailable === nextDate)) && (
        <p className="mt-2 text-sm text-muted-foreground">
          Réservable à partir du {parseKey(firstAvailable).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      )}

      <div aria-live="polite">
        {isLoading || searching ? (
          <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Recherche des disponibilités…
          </p>
        ) : error || searchFailed ? (
          <p className="mt-5 text-sm text-destructive">Impossible de charger les disponibilités. Réessayez.</p>
        ) : !activeDate || (refused && offset === 0 && !activeDay?.slots.length) ? (
          <p className="mt-5 rounded-2xl border border-border bg-card p-4 text-sm leading-relaxed text-muted-foreground">
            {refused && offset === 0 ? SEARCH_RATE_LIMITED_MESSAGE : nothingFound ? "Aucune disponibilité pour le moment." : "Aucun créneau disponible sur ces dates. Consultez les dates suivantes."}
          </p>
        ) : (
          <>
            {renderSlots("CONSEILLÉS · NOUS SERONS DANS VOTRE SECTEUR", advised)}
            {renderSlots("MATIN", morning)}
            {renderSlots("APRÈS-MIDI", afternoon)}
          </>
        )}
      </div>
        </>
      )}
    </div>
  )
}
