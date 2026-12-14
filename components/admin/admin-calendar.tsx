"use client"

import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight, Smartphone } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { statusMeta } from "@/lib/booking/status"
import { formatPrice } from "@/lib/format"
import { BookingDetailDialog } from "@/components/admin/booking-detail-dialog"
import { MyAvailability } from "@/components/admin/my-availability"
import { AGENDA_BLOCKING_STATUSES } from "@/lib/admin/agenda-slots"
import {
  addDaysIso,
  addMonthsIso,
  countPlanned,
  dayRevenueCents,
  dayTimeline,
  mondayOf,
  plannedLabel,
  slotHref,
  slotsLabel,
} from "@/lib/admin/agenda"
import type { AgendaData, AgendaDay, CalendarBooking } from "@/lib/admin/types"

type StaffBooking = CalendarBooking & { staffId?: number | null; staffName?: string }

/* L103 — Jour / 7 jours / Mois (repris de GroomFlow L121, L133, L166, L227) ; l'ancienne vue sur deux semaines est retirée. */
type ViewMode = "day" | "week" | "month"

const VIEWS: { key: ViewMode; label: string }[] = [
  { key: "day", label: "Jour" },
  { key: "week", label: "7 jours" },
  { key: "month", label: "Mois" },
]

const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]

/** Message d'un jour sans créneau libre. */
const NO_SLOT: Record<NonNullable<AgendaDay["reason"]>, string | null> = {
  closed: "Fermé",
  time_off: "Journée bloquée",
  full: "Aucun créneau libre",
  past: null,
  no_duration: null,
}

/* Données de l'agenda (créneaux libres, « Mes disponibilités ») fournies par la page ; absentes des captures. */
const AgendaContext = createContext<AgendaData | null>(null)

export function AgendaProvider({ value, children }: { value: AgendaData; children: ReactNode }) {
  return <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>
}

const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

const longDate = (iso: string, withYear = false) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  })
const monthTitle = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
const dayNum = (iso: string) => Number(iso.slice(8, 10))

/* -------------------------------- Composant ------------------------------- */

export function AdminCalendar({
  bookings,
  phoneSync = false,
  initialDate = null,
  staff,
  activeStaffId = null,
  ownOnly = false,
  employee = false,
}: {
  /** L94 : rôle Collaborateur → pas d'actions de gérant dans la fenêtre d'un rendez-vous. */
  employee?: boolean
  /** L94 : Collaborateur → son agenda seul, sans créneaux ni « Mes disponibilités ». */
  ownOnly?: boolean
  bookings: StaffBooking[]
  /** L94 : collaborateurs (gérant, mode équipe seulement) → filtre + colonnes en vue jour. */
  staff?: { id: number; name: string }[]
  activeStaffId?: number | null
  /** Bouton vers « Mon agenda » (absent des captures marketing). */
  phoneSync?: boolean
  /** Jour demandé (AAAA-MM-JJ, déjà validé) : ouvre la vue « jour ». */
  initialDate?: string | null
}) {
  const agenda = useContext(AgendaContext)
  const today = agenda?.today ?? localToday()
  // Fusion L103 + main : ?date=AAAA-MM-JJ ouvre directement ce jour (vue jour), sinon la semaine d'aujourd'hui.
  const [view, setView] = useState<ViewMode>(initialDate ? "day" : "week")
  const [anchor, setAnchor] = useState(initialDate ?? today)
  const [selected, setSelected] = useState<CalendarBooking | null>(null)

  // Regroupe les réservations par date ISO pour un accès O(1).
  const byDate = useMemo(() => {
    // L94 : en vue « Tous », chaque carte porte le nom du collaborateur.
    const names = new Map(activeStaffId == null ? (staff ?? []).map((m) => [m.id, m.name]) : [])
    const map = new Map<string, StaffBooking[]>()
    for (const b of bookings) {
      const key = b.date.slice(0, 10)
      const list = map.get(key) ?? []
      list.push({ ...b, staffName: b.staffId == null ? undefined : names.get(b.staffId) })
      map.set(key, list)
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime))
    return map
  }, [bookings, staff, activeStaffId])

  const slotsOf = (iso: string) => agenda?.days[iso]?.slots ?? []

  function shift(dir: number) {
    if (view === "day") setAnchor(addDaysIso(anchor, dir))
    else if (view === "week") setAnchor(addDaysIso(anchor, dir * 7))
    else setAnchor(addMonthsIso(anchor, dir))
  }

  // Jours de la période affichée (pour le titre et « N rendez-vous prévus · N créneaux libres »).
  const period = useMemo(() => {
    if (view === "day") return [anchor]
    if (view === "week") return Array.from({ length: 7 }, (_, i) => addDaysIso(mondayOf(anchor), i))
    const first = `${anchor.slice(0, 7)}-01`
    const last = addDaysIso(addMonthsIso(first, 1), -1)
    return Array.from({ length: dayNum(last) }, (_, i) => addDaysIso(first, i))
  }, [view, anchor])

  const title =
    view === "month"
      ? monthTitle(anchor)
      : view === "day"
        ? longDate(anchor, true)
        : `${longDate(period[0]).replace(/^\S+ /, "")} – ${longDate(period[6]).replace(/^\S+ /, "")}`
  // Hors de la fenêtre chargée, l'agenda serait faux (« 0 rendez-vous ») : la navigation s'arrête à ses bornes.
  const atStart = Boolean(agenda && period[0] <= agenda.from)
  const atEnd = Boolean(agenda && period[period.length - 1] >= agenda.to)
  const planned = period.reduce((n, d) => n + countPlanned(byDate.get(d) ?? []), 0)
  const free = period.reduce((n, d) => n + slotsOf(d).length, 0)

  const openDay = (iso: string) => {
    setAnchor(iso)
    setView("day")
  }

  return (
    <div className="flex flex-col gap-6">
      {/* « Mes disponibilités » au-dessus du titre, pleine largeur sur téléphone (aperçu validé). */}
      {agenda && !ownOnly && (
        <div className="-mb-3 sm:flex sm:justify-end">
          <MyAvailability text={agenda.myAvailability} />
        </div>
      )}
      {/* En-tête : navigation + sélecteur de vue */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Calendrier</h1>
          <p className="mt-1 text-sm capitalize text-muted-foreground">{title}</p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {plannedLabel(planned)}
            {agenda && !ownOnly && ` · ${slotsLabel(free)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Précédent" disabled={atStart}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAnchor(today)}>
              Aujourd&apos;hui
            </Button>
            <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Suivant" disabled={atEnd}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          {phoneSync && (
            <Link href="/admin/mon-agenda" className={buttonVariants({ size: "sm" })}>
              <Smartphone className="size-4" /> Relier à mon téléphone
            </Link>
          )}
          <div className="flex rounded-lg border border-border p-0.5">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => setView(v.key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  view === v.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {staff && staff.length > 0 && <StaffSelect staff={staff} activeStaffId={activeStaffId} />}
      {staff && staff.length > 0 && (
        <nav aria-label="Collaborateur" className="hidden flex-wrap gap-2 md:flex">
          <Link href="/admin/calendrier" aria-current={activeStaffId == null ? "true" : undefined} className={cn("rounded-full border px-3 py-1.5 text-sm", activeStaffId == null ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
            Tous
          </Link>
          {staff.map((m) => (
            <Link key={m.id} href={"/admin/calendrier?collab=" + m.id} aria-current={activeStaffId === m.id ? "true" : undefined} className={cn("rounded-full border px-3 py-1.5 text-sm", activeStaffId === m.id ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
              {m.name}
            </Link>
          ))}
        </nav>
      )}

      {view === "month" ? (
        <MonthView anchor={anchor} today={today} byDate={byDate} onOpenDay={openDay} />
      ) : view === "day" ? (
        <DayView
          date={anchor}
          today={today}
          bookings={byDate.get(anchor) ?? []}
          day={agenda?.days[anchor]}
          byDate={byDate}
          onOpenDay={setAnchor}
          onSelect={setSelected}
          columns={activeStaffId == null && staff && staff.length > 1 ? staff : undefined}
          hideTotals={employee}
        />
      ) : (
        <WeekView days={period} today={today} byDate={byDate} agenda={agenda} onSelect={setSelected} hideTotals={employee} />
      )}

      <BookingDetailDialog booking={selected} open={selected !== null} onOpenChange={(v) => !v && setSelected(null)} employee={employee} staff={staff} />
    </div>
  )
}

/** Téléphone : filtre par liste déroulante (le serveur revalide `?collab=`). */
function StaffSelect({ staff, activeStaffId }: { staff: { id: number; name: string }[]; activeStaffId: number | null }) {
  const router = useRouter()
  return (
    <select
      aria-label="Collaborateur"
      value={activeStaffId ?? ""}
      onChange={(e) => router.push("/admin/calendrier" + (e.target.value ? "?collab=" + e.target.value : ""))}
      className="h-11 w-full rounded-md border border-input bg-background px-2 text-sm md:hidden"
    >
      <option value="">Tous les collaborateurs</option>
      {staff.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
  )
}

/* --------------------------------- Vue Jour -------------------------------- */

function DayView({
  date,
  today,
  bookings,
  day,
  byDate,
  onOpenDay,
  onSelect,
  columns,
  hideTotals,
}: {
  /** L94 : Collaborateur → aucun chiffre d'affaires. */
  hideTotals?: boolean
  columns?: { id: number; name: string }[]
  date: string
  today: string
  bookings: StaffBooking[]
  day: AgendaDay | undefined
  byDate: Map<string, CalendarBooking[]>
  onOpenDay: (iso: string) => void
  onSelect: (b: CalendarBooking) => void
}) {
  const week = Array.from({ length: 7 }, (_, i) => addDaysIso(mondayOf(date), i))
  const timeline = dayTimeline(bookings, day?.slots ?? [])
  const revenue = hideTotals ? 0 : dayRevenueCents(bookings)
  const empty = day?.reason ? NO_SLOT[day.reason] : null

  return (
    <div className="flex flex-col gap-4">
      {/* Bandeau des jours de la semaine */}
      <div className="grid grid-cols-7 gap-1">
        {week.map((d, i) => {
          const n = countPlanned(byDate.get(d) ?? [])
          return (
            <button
              key={d}
              type="button"
              onClick={() => onOpenDay(d)}
              aria-pressed={d === date}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center rounded-lg border text-xs",
                d === date ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              <span className={cn(d !== date && "text-muted-foreground")}>{WEEKDAYS[i]}</span>
              <span className={cn("text-sm font-semibold", d === today && d !== date && "text-primary")}>{dayNum(d)}</span>
              {n > 0 && <span className={cn("h-1.5 w-1.5 rounded-full", d === date ? "bg-primary-foreground" : "bg-primary")} />}
            </button>
          )
        })}
      </div>

      {revenue > 0 && <p className="text-right text-xs font-medium text-muted-foreground">Total du jour : {formatPrice(revenue)}</p>}
      {day?.reason === "no_duration" && (
        <p className="text-sm text-muted-foreground">Ajoutez une prestation active pour voir vos créneaux libres.</p>
      )}

      {columns && bookings.length > 0 && <StaffColumns date={date} columns={columns} bookings={bookings} slots={day?.slots ?? []} onSelect={onSelect} />}

      {timeline.length === 0 ? (
        <div className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          <p>Aucune réservation.</p>
          {empty && <p className="mt-1">{empty}</p>}
        </div>
      ) : (
        <div className={cn("overflow-hidden rounded-xl border border-border", columns && bookings.length > 0 && "md:hidden")}>
          {timeline.map((e) => (
            <div key={`${e.kind}-${e.time}-${e.kind === "booking" ? e.booking.id : ""}`} className="flex min-h-12 items-center gap-3 border-b border-border px-3 py-1.5 last:border-b-0">
              <span className="w-12 shrink-0 text-sm text-muted-foreground">{e.time}</span>
              {e.kind === "booking" ? (
                <div className="min-w-0 flex-1">
                  <EventChip booking={e.booking} onSelect={onSelect} />
                </div>
              ) : (
                <Link
                  href={slotHref(date, e.time)}
                  className="flex min-h-10 flex-1 items-center justify-center rounded-lg border border-dashed border-primary/40 text-sm font-medium text-primary hover:bg-primary/5"
                >
                  + {e.time}
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Ordinateur, vue jour : une colonne par collaborateur, une ligne par heure. Le « + heure » est dans la colonne des
 * heures : le créneau est libre pour l'équipe, pas pour un collaborateur précis.
 */
function StaffColumns({
  date,
  columns,
  bookings,
  slots,
  onSelect,
}: {
  date: string
  columns: { id: number; name: string }[]
  bookings: StaffBooking[]
  slots: string[]
  onSelect: (b: CalendarBooking) => void
}) {
  // Un rendez-vous annulé n'occupe plus personne : listé à part, hors des colonnes.
  const active = bookings.filter((b) => (AGENDA_BLOCKING_STATUSES as readonly string[]).includes(b.status))
  const cancelled = bookings.filter((b) => !active.includes(b))
  // Tout rendez-vous sans colonne (non attribué, collaborateur désactivé) reste visible dans « Sans attribution ».
  const columnOf = (b: StaffBooking) => columns.find((c) => c.id === b.staffId)?.id ?? -1
  const all = active.some((b) => columnOf(b) === -1) ? [...columns, { id: -1, name: "Sans attribution" }] : columns
  const times = [...new Set([...active.map((b) => b.startTime), ...slots])].sort()
  return (
    <div className="hidden gap-2 md:grid" style={{ gridTemplateColumns: "4.5rem repeat(" + all.length + ", minmax(0, 1fr))" }}>
      <span />
      {all.map((c) => (
        <p key={c.id} className="text-center text-sm font-semibold text-foreground">
          {c.name}
        </p>
      ))}
      {times.map((t) => (
        <Fragment key={t}>
          {slots.includes(t) ? (
            <Link href={slotHref(date, t)} className="self-center text-sm font-medium text-primary hover:underline">
              + {t}
            </Link>
          ) : (
            <span className="self-center text-sm text-muted-foreground">{t}</span>
          )}
          {all.map((c) => {
            const here = active.filter((b) => b.startTime === t && columnOf(b) === c.id)
            return (
              <div key={c.id} className="space-y-1">
                {here.length ? here.map((b) => <EventChip key={b.id} booking={b} onSelect={onSelect} hideStaff />) : <p className="py-2 text-center text-muted-foreground">—</p>}
              </div>
            )
          })}
        </Fragment>
      ))}
      {cancelled.length > 0 && (
        <div className="col-span-full space-y-1 border-t border-border pt-2">
          <p className="text-sm font-semibold text-muted-foreground">Annulés</p>
          {cancelled.map((b) => (
            <EventChip key={b.id} booking={b} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  )
}

/* -------------------------------- Vue 7 jours ------------------------------- */

function WeekView({
  days,
  today,
  byDate,
  agenda,
  onSelect,
  hideTotals,
}: {
  hideTotals?: boolean
  days: string[]
  today: string
  byDate: Map<string, CalendarBooking[]>
  agenda: AgendaData | null
  onSelect: (b: CalendarBooking) => void
}) {
  return (
    <>
      {/* Téléphone : liste par jour */}
      <div className="space-y-3 lg:hidden">
        {days.map((iso) => {
          const dayBookings = byDate.get(iso) ?? []
          const revenue = hideTotals ? 0 : dayRevenueCents(dayBookings)
          return (
            <div key={iso} className={cn("rounded-xl border border-border p-4", iso === today && "border-primary/40 bg-primary/5")}>
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold capitalize text-foreground">{longDate(iso)}</span>
                  {iso === today && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-sm font-medium text-primary-foreground">Aujourd&apos;hui</span>
                  )}
                </div>
                {revenue > 0 && <span className="text-xs font-medium text-muted-foreground">Total du jour : {formatPrice(revenue)}</span>}
              </div>
              {dayBookings.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune réservation.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {dayBookings.map((b) => (
                    <EventChip key={b.id} booking={b} onSelect={onSelect} />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Ordinateur : semaine en colonnes, clic sur un créneau vide → Nouveau RDV prérempli */}
      <div className="hidden grid-cols-7 gap-2 lg:grid">
        {days.map((iso, i) => {
          const dayBookings = byDate.get(iso) ?? []
          const day = agenda?.days[iso]
          const revenue = hideTotals ? 0 : dayRevenueCents(dayBookings)
          const empty = day?.reason ? NO_SLOT[day.reason] : null
          return (
            <div key={iso} className={cn("flex min-h-48 flex-col gap-1.5 rounded-xl border border-border p-2", iso === today && "border-primary/40 bg-primary/5")}>
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-foreground">
                  {WEEKDAYS[i]} {dayNum(iso)}
                </span>
                {revenue > 0 && <span className="text-sm text-muted-foreground">{formatPrice(revenue)}</span>}
              </div>
              {dayBookings.map((b) => (
                <EventChip key={b.id} booking={b} onSelect={onSelect} compact />
              ))}
              {(day?.slots ?? []).map((t) => (
                <Link key={t} href={slotHref(iso, t)} className="rounded px-1 py-0.5 text-center text-xs font-medium text-primary hover:bg-primary/10">
                  + {t}
                </Link>
              ))}
              {dayBookings.length === 0 && !day?.slots.length && empty && <p className="text-center text-xs text-muted-foreground">{empty}</p>}
            </div>
          )
        })}
      </div>
    </>
  )
}

/* ------------------------------ Vue Mois (grille) ------------------------- */

function MonthView({
  anchor,
  today,
  byDate,
  onOpenDay,
}: {
  anchor: string
  today: string
  byDate: Map<string, CalendarBooking[]>
  onOpenDay: (iso: string) => void
}) {
  const gridStart = mondayOf(`${anchor.slice(0, 7)}-01`)
  const cells = Array.from({ length: 42 }, (_, i) => addDaysIso(gridStart, i))

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="grid grid-cols-7 border-b border-border bg-muted/30">
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-2 py-2 text-center text-xs font-semibold text-muted-foreground">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((iso, i) => {
          const n = countPlanned(byDate.get(iso) ?? [])
          const inMonth = iso.slice(0, 7) === anchor.slice(0, 7)
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onOpenDay(iso)}
              aria-label={`${longDate(iso)} : ${plannedLabel(n)}`}
              className={cn(
                "flex min-h-16 flex-col items-center gap-1 border-b border-r border-border p-1.5 hover:bg-muted/50 sm:min-h-20",
                i % 7 === 6 && "border-r-0",
                !inMonth && "bg-muted/20",
              )}
            >
              <span
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium",
                  iso === today ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  !inMonth && "opacity-40",
                )}
              >
                {dayNum(iso)}
              </span>
              {n > 0 && <span className="rounded-full bg-primary px-1.5 text-sm font-semibold text-primary-foreground">{n}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ------------------------------ Puce événement ---------------------------- */

function EventChip({
  booking,
  onSelect,
  compact = false,
  hideStaff = false,
}: {
  booking: StaffBooking
  onSelect: (b: CalendarBooking) => void
  compact?: boolean
  /** La colonne porte déjà le nom. */
  hideStaff?: boolean
}) {
  const meta = statusMeta(booking.status)
  const who = booking.staffName && !hideStaff ? " — " + booking.staffName : ""
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onSelect(booking)}
        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-sm hover:bg-muted"
        title={`${booking.startTime} ${booking.customerName}`}
      >
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", meta.dot)} />
        <span className="truncate font-medium text-foreground">{booking.startTime}</span>
        <span className="truncate text-muted-foreground">
          {booking.customerName}
          {who}
        </span>
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={() => onSelect(booking)}
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-muted/50"
    >
      <span className={cn("h-8 w-1 shrink-0 rounded-full", meta.dot)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {booking.customerName}
          {who}
        </p>
        <p className="text-xs text-muted-foreground">
          {booking.startTime}–{booking.endTime} · {booking.vehicles} véh.
        </p>
      </div>
      <span className="shrink-0 text-xs font-medium text-muted-foreground">{formatPrice(booking.totalCents)}</span>
    </button>
  )
}
