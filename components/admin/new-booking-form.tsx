"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import { ArrowLeft, Check, Plus, Search, UserPlus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatPrice, formatDuration } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"
import { missingForBooking, type AdminBookingPreview } from "@/lib/booking/admin-booking"
import type { KnownVehicleChoice } from "@/lib/admin/last-service"
import type { DayAgendaLine } from "@/lib/admin/day-agenda"
import type { PublicLocation } from "@/lib/booking/location-shared"
import {
  createNewBookingAction,
  dayAgendaAction,
  freeSlotsAction,
  previewNewBookingAction,
  type NewBookingFormInput,
} from "@/app/admin/(dashboard)/reservations/nouveau/actions"

type ClientRow = { key: string; ref: { id: number } | { bookingId: number }; name: string; phone: string | null; email: string | null; address: string | null; vehicles: KnownVehicleChoice[] }
type Service = { id: number; name: string; basePriceCents: number; durationMin: number }
type Option = { id: number; name: string; priceCents: number }
type Line = { brand: string; model: string; plate: string; gabaritId: number | undefined; serviceId: number | undefined; optionIds: number[]; knownKey: string | null }

const emptyLine = (): Line => ({ brand: "", model: "", plate: "", gabaritId: undefined, serviceId: undefined, optionIds: [], knownKey: null })
const fromKnown = (v: KnownVehicleChoice, g: { id: number }[], s: { id: number }[]): Line => ({
  ...emptyLine(),
  brand: v.brand,
  model: v.model,
  plate: v.plate,
  gabaritId: g.some((x) => x.id === v.vehicleTypeId) ? (v.vehicleTypeId ?? undefined) : undefined,
  knownKey: v.key,
  // Dernière prestation faite sur ce véhicule, proposée d'office (modifiable) si elle existe encore.
  serviceId: s.some((x) => x.id === v.last?.serviceId) ? v.last?.serviceId : undefined,
})
// Un seul véhicule connu : proposé d'office avec sa dernière prestation.
const linesFor = (c: ClientRow, g: { id: number }[], s: { id: number }[]): Line[] => [c.vehicles.length === 1 ? fromKnown(c.vehicles[0], g, s) : emptyLine()]
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
const field = "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"

export function NewBookingForm({
  clients,
  gabarits,
  services,
  options,
  prices,
  location,
  defaultDate,
  tenantParam,
  initial,
  historyFailed,
}: {
  clients: ClientRow[]
  gabarits: { id: number; name: string }[]
  services: Service[]
  options: Option[]
  prices: { serviceId: number; vehicleTypeId: number; priceCents: number }[]
  location: PublicLocation
  defaultDate: string
  tenantParam: string | null
  initial: { key?: string; date?: string; time?: string }
  historyFailed?: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const [query, setQuery] = useState("")
  const start = clients.find((c) => c.key === initial.key) ?? null
  // L'adresse de l'atelier (ancien RDV sur place) n'est jamais reprise comme adresse du client.
  const addressFor = (c: ClientRow) => (c.address && c.address !== location.workshopAddress ? c.address : "")
  const [clientKey, setClientKey] = useState<string | null>(start?.key ?? null)
  const [creating, setCreating] = useState(false)
  const [nc, setNc] = useState({ name: "", phone: "", email: "" })
  const [lines, setLines] = useState<Line[]>(() => (start ? linesFor(start, gabarits, services) : [emptyLine()]))
  const [date, setDate] = useState(initial.date ?? defaultDate)
  // Aucune heure par défaut : le pro choisit toujours une heure qu'il voit.
  const [time, setTime] = useState(initial.time ?? "")
  const [otherTime, setOtherTime] = useState(false)
  const [address, setAddress] = useState(start ? addressFor(start) : "")
  const [locationType, setLocationType] = useState<"client" | "workshop">("client")
  const [notes, setNotes] = useState("")
  const [sendEmail, setSendEmail] = useState(start ? Boolean(start.email) : true)
  const [confirmWarnings, setConfirmWarnings] = useState(false)

  const [slots, setSlots] = useState<string[] | null>(null)
  const [agenda, setAgenda] = useState<DayAgendaLine[] | null>(null)
  const [preview, setPreview] = useState<AdminBookingPreview | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const client = clients.find((c) => c.key === clientKey) ?? null
  const bothPlaces = location.mobile && location.workshop
  const atWorkshop = location.workshop && (!location.mobile || locationType === "workshop")
  const recent = clients.slice(0, 5)
  const results = useMemo(() => {
    const q = norm(query.trim())
    if (!q) return []
    const digits = q.replace(/\D/g, "")
    return clients
      .filter(
        (c) =>
          norm(c.name).includes(q) ||
          (digits.length >= 3 && (c.phone ?? "").replace(/\D/g, "").includes(digits)) ||
          c.vehicles.some((v) => norm(`${v.brand} ${v.model} ${v.plate}`).includes(q)),
      )
      .slice(0, 8)
  }, [clients, query])

  const missing = missingForBooking({
    client: client ? { kind: "existing" } : creating ? { kind: "new", name: nc.name, phone: nc.phone } : null,
    lines: lines.map((l) => ({ brand: l.brand, model: l.model, gabaritId: l.gabaritId, serviceId: l.serviceId })),
    date,
    startTime: time,
  })

  // Un changement de saisie annule les avertissements déjà confirmés.
  useEffect(() => {
    setConfirmWarnings(false)
    setWarnings([])
    setError(null)
  }, [clientKey, creating, nc, lines, date, time, address, locationType])

  function selectClient(c: ClientRow) {
    setClientKey(c.key)
    setCreating(false)
    setQuery("")
    setAddress(addressFor(c))
    setSendEmail(Boolean(c.email))
    setLines(linesFor(c, gabarits, services))
  }

  // « Changer » : rien du client précédent (véhicule, adresse) ne doit rester.
  function resetClient() {
    setClientKey(null)
    setCreating(false)
    setAddress("")
    setSendEmail(true)
    setLines([emptyLine()])
  }

  function changeDate(next: string) {
    setDate(next)
    setAgenda(null)
    setSlots(null)
  }

  const patch = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))

  const linesKey = JSON.stringify(lines.map((l) => [l.gabaritId, l.serviceId, l.optionIds]))
  const slotsLines = useMemo(
    () => lines.filter((l) => l.gabaritId && l.serviceId).map((l) => ({ vehicleTypeId: l.gabaritId!, serviceId: l.serviceId!, optionIds: l.optionIds })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linesKey],
  )

  // Créneaux libres + RDV déjà prévus : une réponse tardive d'une ancienne date est ignorée.
  const dateRef = useRef(date)
  useEffect(() => {
    dateRef.current = date
    let alive = true
    dayAgendaAction(date).then((r) => alive && dateRef.current === date && setAgenda(r.ok ? r.lines : null)).catch(() => alive && setAgenda(null))
    freeSlotsAction(date, slotsLines).then((r) => alive && dateRef.current === date && setSlots(r.ok ? r.slots : null)).catch(() => alive && setSlots(null))
    return () => {
      alive = false
    }
  }, [date, slotsLines])

  const input = (): NewBookingFormInput => ({
    client: client ? client.ref :{ name: nc.name, phone: nc.phone, email: nc.email },
    lines: lines.map((l) => ({
      vehicleTypeId: l.gabaritId!,
      serviceId: l.serviceId!,
      optionIds: l.optionIds,
      brand: l.brand,
      model: l.model,
      ...(l.plate.trim() ? { plate: l.plate } : {}),
    })),
    date,
    startTime: time,
    address,
    locationType,
    notes,
    sendEmail,
    confirmWarnings,
  })

  // Total fixé en bas : calculé par le serveur (même moteur que la réservation en ligne).
  useEffect(() => {
    setPreview(null)
    setMessage(null)
    if (missing) return
    let alive = true
    const t = setTimeout(() => {
      previewNewBookingAction(input())
        .then((r) => {
          if (!alive) return
          if (r.ok) setPreview(r.preview)
          else setMessage(r.error)
        })
        .catch(() => alive && setMessage("Le prix n'a pas pu être calculé : réessayez dans un instant."))
    }, 350)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, clientKey, nc, linesKey, date, time, address, locationType])

  function submit() {
    setError(null)
    startTransition(async () => {
      const r = await createNewBookingAction({ ...input(), expectedTotalCents: preview?.totalCents, confirmedWarnings: warnings })
      if (r.ok) {
        router.push(withTenant(`/admin/reservations/${r.bookingId}`, tenantParam))
        return
      }
      setError(r.error)
      setWarnings(r.warnings ?? [])
      setConfirmWarnings(false)
      // Total ou avertissements changés depuis l'aperçu : on réaffiche le calcul du serveur.
      if (r.preview) setPreview(r.preview)
    })
  }

  const hasWarnings = warnings.length > 0
  // Grille : créneaux libres + heures de début déjà prises (grisées, barrées).
  const freeSet = new Set(slots ?? [])
  const taken = new Set((agenda ?? []).map((a) => a.startTime).filter((t) => slots !== null && !freeSet.has(t)))
  const gridTimes = [...new Set([...(slots ?? []), ...taken])].sort()
  const shownWarnings = hasWarnings ? warnings : (preview?.warnings ?? [])
  // Même repli que le moteur de prix : tarif du gabarit, sinon prix de base de la prestation.
  const priceOf = (l: Line) => {
    if (!l.serviceId || !l.gabaritId) return undefined
    const cents = prices.find((p) => p.serviceId === l.serviceId && p.vehicleTypeId === l.gabaritId)?.priceCents ?? services.find((s) => s.id === l.serviceId)?.basePriceCents
    return cents && cents > 0 ? cents : undefined
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-40 lg:max-w-5xl lg:pb-8">
      <div className="space-y-2">
        <Link href={withTenant("/admin/reservations", tenantParam)} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Retour aux réservations
        </Link>
        <h1 className="text-2xl font-semibold text-foreground">Nouveau RDV</h1>
        {historyFailed && (
          <p role="alert" className="text-sm text-destructive">
            Vos anciennes réservations n&apos;ont pas pu être chargées : véhicules et clients sans fiche manquent. Rechargez la page.
          </p>
        )}
      </div>

      <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-6">
      {/* 1. Client */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Client</h2>
        {client ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">{client.name}</p>
              <p className="truncate text-xs text-muted-foreground">{[client.phone, client.email].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" onClick={resetClient} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
              <X className="size-4" aria-hidden="true" /> Changer
            </button>
          </div>
        ) : creating ? (
          <div className="space-y-2">
            <input className={field} placeholder="Nom et prénom" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} autoComplete="off" />
            <input className={field} placeholder="Téléphone" inputMode="tel" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
            <input className={field} placeholder="E-mail (facultatif)" inputMode="email" value={nc.email} onChange={(e) => { setNc({ ...nc, email: e.target.value }); setSendEmail(Boolean(e.target.value)) }} />
            <button type="button" onClick={resetClient} className="min-h-11 text-sm font-medium text-muted-foreground">Annuler la nouvelle fiche</button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input className={cn(field, "pl-9")} placeholder="Nom, véhicule ou téléphone" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher un client" />
            </div>
            {query.trim() ? (
              results.length ? (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {results.map((c) => (
                    <li key={c.key}>
                      <button type="button" onClick={() => selectClient(c)} className="flex min-h-12 w-full flex-col items-start justify-center px-3 text-left">
                        <span className="text-sm font-medium text-foreground">{c.name}</span>
                        <span className="text-xs text-muted-foreground">{[c.phone, c.vehicles[0] ? `${c.vehicles[0].brand} ${c.vehicles[0].model}`.trim() : null].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Aucune fiche ne correspond.</p>
              )
            ) : recent.length ? (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">Clients récents</p>
                <div className="flex flex-wrap gap-2">
                  {recent.map((c) => (
                    <button key={c.key} type="button" onClick={() => selectClient(c)} className="min-h-11 rounded-full border border-border bg-background px-4 text-sm font-medium text-foreground">
                      {[c.name, c.vehicles[0] ? `${c.vehicles[0].brand} ${c.vehicles[0].model}`.trim() : null].filter(Boolean).join(" · ")}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <button type="button" onClick={() => setCreating(true)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
              <UserPlus className="size-4" aria-hidden="true" /> Nouvelle fiche client
            </button>
          </>
        )}
      </section>

      {!client && !creating ? (
        <p className="text-sm text-muted-foreground">Les choix suivants apparaissent après la fiche client.</p>
      ) : (
      <>
      {/* 2. Véhicules et prestations */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Véhicule et prestation</h2>
        {lines.map((l, i) => {
          const known = client?.vehicles ?? []
          const last = known.find((v) => v.key === l.knownKey)?.last ?? null
          return (
            <div key={i} className="space-y-3 rounded-lg border border-border p-3">
              {known.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {known.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => patch(i, fromKnown(v, gabarits, services))}
                      aria-pressed={l.knownKey === v.key}
                      className={cn("min-h-11 rounded-full border px-4 text-sm font-medium", l.knownKey === v.key ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground")}
                    >
                      {[`${v.brand} ${v.model}`.trim(), v.plate].filter(Boolean).join(" · ")}
                    </button>
                  ))}
                  <button type="button" onClick={() => patch(i, emptyLine())} className="min-h-11 rounded-full border border-dashed border-border px-4 text-sm font-medium text-muted-foreground">
                    Autre véhicule
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <input className={field} placeholder="Marque" value={l.brand} onChange={(e) => patch(i, { brand: e.target.value, knownKey: null })} />
                <input className={field} placeholder="Modèle" value={l.model} onChange={(e) => patch(i, { model: e.target.value, knownKey: null })} />
                <input className={field} placeholder="Plaque (facultatif)" value={l.plate} onChange={(e) => patch(i, { plate: e.target.value, knownKey: null })} />
                <select className={field} value={l.gabaritId ?? ""} onChange={(e) => patch(i, { gabaritId: e.target.value ? Number(e.target.value) : undefined })} aria-label="Gabarit">
                  <option value="">Gabarit…</option>
                  {gabarits.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
              {last && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3 text-sm">
                  <span className="text-foreground">Dernière prestation : <strong>{last.serviceName}</strong> ({last.label})</span>
                  {l.serviceId !== last.serviceId && (
                    <button type="button" onClick={() => patch(i, { serviceId: last.serviceId })} className="min-h-11 rounded-lg border border-primary px-3 text-sm font-semibold text-primary">
                      Choisir la même prestation
                    </button>
                  )}
                </div>
              )}
              <select className={field} value={l.serviceId ?? ""} onChange={(e) => patch(i, { serviceId: e.target.value ? Number(e.target.value) : undefined })} aria-label="Prestation">
                <option value="">Prestation…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              {priceOf(l) != null && <p className="text-xs text-muted-foreground">Tarif catalogue : {formatPrice(priceOf(l)!)}</p>}
              {options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {options.map((o) => {
                    const on = l.optionIds.includes(o.id)
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => patch(i, { optionIds: on ? l.optionIds.filter((x) => x !== o.id) : [...l.optionIds, o.id] })}
                        className={cn("inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm", on ? "border-primary bg-primary/10 text-primary" : "border-border text-foreground")}
                      >
                        {on && <Check className="size-4" aria-hidden="true" />} {o.name} (+{formatPrice(o.priceCents)})
                      </button>
                    )
                  })}
                </div>
              )}
              {lines.length > 1 && (
                <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="min-h-11 text-sm font-medium text-destructive">
                  Retirer ce véhicule
                </button>
              )}
            </div>
          )
        })}
        <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
          <Plus className="size-4" aria-hidden="true" /> Ajouter un véhicule
        </button>
      </section>

      {/* 3. Date, heure, lieu */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Date et heure</h2>
        <input type="date" className={field} value={date} onChange={(e) => e.target.value && changeDate(e.target.value)} aria-label="Date" />
        {agenda && (
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Déjà prévu ce jour-là</p>
            {agenda.length === 0 ? (
              <p className="text-muted-foreground">Rien de prévu.</p>
            ) : (
              <ul className="space-y-0.5">
                {agenda.map((a, i) => (
                  <li key={i} className="text-foreground">
                    {a.startTime} – {a.endTime}{a.customerName ? ` · ${a.customerName}` : ""} · {a.vehicles}{a.city ? ` · ${a.city}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="grid grid-cols-4 gap-2">
          {gridTimes.map((s) => taken.has(s) ? (
            <span key={s} aria-label={`${s} déjà pris`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-muted/40 text-sm text-muted-foreground line-through">{s}</span>
          ) : (
            <button
              key={s}
              type="button"
              aria-pressed={!otherTime && time === s}
              onClick={() => { setTime(s); setOtherTime(false) }}
              className={cn("min-h-11 rounded-lg border text-sm font-medium", !otherTime && time === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground")}
            >
              {s}
            </button>
          ))}
          <button type="button" onClick={() => setOtherTime(true)} aria-pressed={otherTime} className={cn("min-h-11 rounded-lg border border-dashed text-sm font-medium", otherTime ? "border-primary text-primary" : "border-border text-muted-foreground")}>
            Autre heure
          </button>
        </div>
        {slots && slots.length === 0 && <p className="text-xs text-muted-foreground">Aucun créneau libre ce jour-là : utilisez « Autre heure ».</p>}
        {/* Heure hors grille : toujours visible, jamais retenue à l'insu du pro. */}
        {(otherTime || !slots || (time !== "" && !slots.includes(time))) && <input type="time" className={field} value={time} onChange={(e) => setTime(e.target.value)} aria-label="Heure" />}
        {bothPlaces && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Lieu du RDV">
            {([["client", "Chez le client"], ["workshop", "À l'atelier"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={locationType === value}
                onClick={() => setLocationType(value)}
                className={cn("min-h-11 rounded-lg border text-sm font-medium", locationType === value ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {atWorkshop ? (
          <p className="text-sm text-muted-foreground">À l&apos;atelier : {location.workshopAddress}</p>
        ) : (
          <input className={field} placeholder="Adresse du RDV" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" />
        )}
        <textarea className={cn(field, "min-h-20 py-2")} placeholder="Note interne (facultatif)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        {(client?.email || nc.email) && (
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="size-5" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
            Envoyer la confirmation par e-mail
          </label>
        )}
      </section>
      </>
      )}
      </div>

      {/* Mobile : barre fixe en bas. Ordinateur : colonne « Récapitulatif » à droite. */}
      <div className="fixed inset-x-0 bottom-16 z-30 border-t border-border bg-card/95 p-3 backdrop-blur lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-6 lg:rounded-xl lg:border" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}>
        <div className="mx-auto max-w-2xl space-y-2 lg:max-w-none">
          <h2 className="hidden text-sm font-semibold uppercase tracking-wide text-muted-foreground lg:block">Récapitulatif</h2>
          {shownWarnings.length > 0 && (
            <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground">
              <ul className="list-disc space-y-0.5 pl-4">{shownWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
              {hasWarnings && (
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-5" checked={confirmWarnings} onChange={(e) => setConfirmWarnings(e.target.checked)} />
                  Je confirme, créer quand même
                </label>
              )}
            </div>
          )}
          {(error || message) && <p role="alert" className="text-xs text-destructive">{error ?? message}</p>}
          <div className="text-center text-sm">
            {preview || missing ? (
              <p className="font-semibold text-foreground">Total {preview ? formatPrice(preview.totalCents) : "—"}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Calcul du prix…</p>
            )}
            {preview && <p className="text-xs text-muted-foreground">{time} · {formatDuration(preview.totalDurationMin)} · fin vers {preview.endTime}</p>}
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={Boolean(missing) || pending || !preview || (hasWarnings && !confirmWarnings)}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          >
            {pending ? "Création…" : "Créer le RDV"}
          </button>
          {missing && <p className="text-center text-xs text-muted-foreground">{missing}</p>}
        </div>
      </div>
      </div>
    </div>
  )
}
