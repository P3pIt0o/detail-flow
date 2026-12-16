"use client"

import { useEffect, useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { formatDateShort, formatPrice } from "@/lib/format"
import { timeChoices } from "@/lib/admin/agenda"
import { clientMatchesQuery, vehicleLabel } from "@/lib/admin/client-crm"
import type { VehicleChoice } from "@/lib/admin/last-service"
import type { AdminBookingPreview } from "@/lib/booking/admin-booking"
import {
  createNewBookingAction,
  freeSlotsAction,
  previewNewBookingAction,
  type NewBookingFormInput,
} from "@/app/admin/(dashboard)/reservations/nouveau/actions"

type ClientRow = { id: number; name: string; phone: string | null; email: string | null; address: string | null }

const selectClass =
  "h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
const fieldClass = "h-11"
const chipClass = (active: boolean) =>
  cn(
    "min-h-11 rounded-lg border px-3 text-sm font-medium",
    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
  )

/** Recherche par nom, téléphone ou véhicule (marque, modèle, plaque) ; saisie vide = toutes les fiches. */
export function matchClients(clients: ClientRow[], vehicles: Record<number, VehicleChoice[]>, search: string): ClientRow[] {
  return clients.filter((c) =>
    clientMatchesQuery({ ...c, vehicles: (vehicles[c.id] ?? []).flatMap((v) => [`${v.brand} ${v.model}`, v.plate]) }, search),
  )
}

/** Au changement de véhicule : la prestation proposée part avec l'ancien, celle choisie à la main reste. */
export function nextServiceId(current: number | null, previous: VehicleChoice | null, next: VehicleChoice | null): number | null {
  return current == null || current === previous?.last?.serviceId ? (next?.last?.serviceId ?? null) : current
}

export function NewBookingForm(props: {
  clients: ClientRow[]
  /** L104 : véhicules déjà vus par fiche (id 0 = client sans fiche repris de `?booking=`). */
  vehicles: Record<number, VehicleChoice[]>
  gabarits: { id: number; name: string }[]
  services: { id: number; name: string; durationMin: number }[]
  options: { id: number; name: string; priceCents: number }[]
  location: { mobile: boolean; workshop: boolean; workshopAddress: string | null }
  defaultDate: string
  defaultTime: string
  /** L106 : fiche présélectionnée (déjà vérifiée côté serveur). */
  defaultClientId?: number | null
  /** L106 : client sans fiche, coordonnées reprises de sa dernière réservation. */
  defaultNewClient?: { name: string; phone: string; email: string; address: string } | null
}) {
  const router = useRouter()
  const [search, setSearch] = useState("")
  const [clientId, setClientId] = useState<number | null>(props.defaultClientId ?? null)
  const [isNew, setIsNew] = useState(Boolean(props.defaultNewClient))
  const [newClient, setNewClient] = useState(() => {
    const d = props.defaultNewClient
    return { name: d?.name ?? "", phone: d?.phone ?? "", email: d?.email ?? "" }
  })
  const soleGabarit = props.gabarits.length === 1 ? props.gabarits[0].id : null
  const gabaritOf = (v: VehicleChoice | null) => props.gabarits.find((g) => g.name === v?.type)?.id ?? soleGabarit
  const vehiclesOf = (key: number | null) => (key == null ? [] : (props.vehicles[key] ?? []))
  // Un seul véhicule connu : choisi d'office.
  const only = (list: VehicleChoice[]) => (list.length === 1 ? list[0] : null)
  const [first] = useState(() => only(vehiclesOf(props.defaultClientId ?? (props.defaultNewClient ? 0 : null))))
  const [picked, setPicked] = useState<VehicleChoice | null>(first)
  // Vrai même après retouche de la marque : ce véhicule reste celui de la fiche et ne suit pas une autre.
  const [fromChip, setFromChip] = useState(Boolean(first))
  const [vehicleTypeId, setVehicleTypeId] = useState<number | null>(() => gabaritOf(first))
  const [brand, setBrand] = useState(first?.brand ?? "")
  const [model, setModel] = useState(first?.model ?? "")
  const [serviceId, setServiceId] = useState<number | null>(first?.last?.serviceId ?? null)
  const [optionIds, setOptionIds] = useState<number[]>([])
  const [date, setDate] = useState(props.defaultDate)
  const [startTime, setStartTime] = useState(props.defaultTime)
  const [otherTime, setOtherTime] = useState(false)
  // Créneaux libres et RDV du jour choisi (mêmes règles que l'agenda) ; null = en cours de lecture ou indisponible.
  const [day, setDay] = useState<Awaited<ReturnType<typeof freeSlotsAction>>>(null)
  const freeSlots = day?.slots ?? null
  useEffect(() => {
    let stale = false
    setDay(null)
    freeSlotsAction(date)
      .then((d) => !stale && setDay(d))
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [date])
  const workshopOnly = props.location.workshop && !props.location.mobile
  const [atWorkshop, setAtWorkshop] = useState(workshopOnly)
  const [address, setAddress] = useState(() => props.clients.find((c) => c.id === props.defaultClientId)?.address ?? props.defaultNewClient?.address ?? "")
  const [notes, setNotes] = useState("")
  const [sendEmail, setSendEmail] = useState(false)

  const [preview, setPreview] = useState<AdminBookingPreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [duplicate, setDuplicate] = useState<{ id: number; name: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const client = props.clients.find((c) => c.id === clientId) ?? null
  const matches = useMemo(
    () => matchClients(props.clients, props.vehicles, search).slice(0, search.trim() ? 8 : 6),
    [search, props.clients, props.vehicles],
  )
  const vehicleChoices = vehiclesOf(client ? client.id : isNew && props.defaultNewClient ? 0 : null)

  /** Remplit (ou vide, `null` = « Autre véhicule ») gabarit, marque, modèle et prestation. */
  function applyVehicle(v: VehicleChoice | null) {
    setPicked(v)
    setFromChip(Boolean(v))
    setVehicleTypeId(gabaritOf(v))
    setBrand(v?.brand ?? "")
    setModel(v?.model ?? "")
    setServiceId(nextServiceId(serviceId, picked, v))
  }
  /** Changement de client : son véhicule ne suit pas une autre fiche ; une saisie à la main est gardée. */
  function switchVehicles(key: number | null) {
    const next = only(vehiclesOf(key))
    if (fromChip) applyVehicle(next)
    else if (next && !brand && !model) applyVehicle(next)
  }

  /** Marque ou modèle retapé : c'est un autre véhicule, son gabarit et sa prestation proposée ne valent plus. */
  function typeVehicle(set: (value: string) => void, value: string) {
    if (picked) {
      setPicked(null)
      setVehicleTypeId(soleGabarit)
      setServiceId(nextServiceId(serviceId, picked, null))
    }
    set(value)
  }

  const needsAddress = !atWorkshop
  const missing = (() => {
    if (!client && !isNew) return "Choisissez une fiche client."
    if (isNew && newClient.name.trim().length < 2) return "Indiquez le nom de la personne."
    if (isNew && newClient.phone.replace(/\D/g, "").length < 6) return "Indiquez le téléphone de la personne."
    if (!vehicleTypeId) return "Choisissez le gabarit du véhicule."
    if (!brand.trim() || !model.trim()) return "Indiquez la marque et le modèle du véhicule."
    if (!serviceId) return "Choisissez une prestation."
    if (!date || !startTime) return "Choisissez la date et l'heure."
    if (needsAddress && address.trim().length < 5) return "Indiquez l'adresse du RDV."
    return null
  })()

  const input = (confirmWarnings: boolean): NewBookingFormInput => ({
    client: client ? { id: client.id } : { name: newClient.name, phone: newClient.phone, email: newClient.email },
    vehicle: { vehicleTypeId: vehicleTypeId ?? 0, brand, model, plate: picked?.plate },
    serviceId: serviceId ?? 0,
    optionIds,
    date,
    startTime,
    atWorkshop,
    address,
    notes,
    sendEmail,
    confirmWarnings,
  })

  // Aperçu du prix et des avertissements, recalculé par le serveur dès que la saisie est complète.
  const previewKey = missing ? null : JSON.stringify({ ...input(false), notes: "", sendEmail: false })
  useEffect(() => {
    setWarnings(null)
    if (!previewKey) {
      setPreview(null)
      setPreviewError(null)
      return
    }
    let stale = false
    const t = setTimeout(async () => {
      const r = await previewNewBookingAction(JSON.parse(previewKey)).catch(() => ({ ok: false as const, error: "Le prix n'a pas pu être calculé : réessayez dans un instant." }))
      if (stale) return
      if (r.ok) {
        setPreview(r.preview)
        setPreviewError(null)
      } else {
        setPreview(null)
        setPreviewError(r.error)
      }
    }, 350)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [previewKey])

  function pickClient(c: ClientRow) {
    switchVehicles(c.id)
    setClientId(c.id)
    setIsNew(false)
    setDuplicate(null)
    if (!address && c.address) setAddress(c.address)
  }

  function submit(confirmWarnings: boolean) {
    setError(null)
    startTransition(async () => {
      const r = await createNewBookingAction(input(confirmWarnings)).catch(() => ({
        ok: false as const,
        error: "La connexion a été coupée : vérifiez le réseau puis réessayez.",
      }))
      if (r.ok) {
        router.push(`/admin/reservations/${r.bookingId}`)
        return
      }
      setError(r.error)
      setWarnings("warnings" in r && r.warnings ? r.warnings : null)
      setDuplicate("duplicate" in r && r.duplicate ? r.duplicate : null)
    })
  }

  const times = timeChoices(freeSlots ?? [], startTime)
  const hasEmail = client ? Boolean(client.email) : Boolean(newClient.email.trim())

  return (
    // La barre fixe grandit avec l'erreur : la réserve suit, pour ne pas masquer les derniers champs.
    <div className={cn("mx-auto flex max-w-xl flex-col gap-6 lg:pb-16", error ? "pb-96" : "pb-44")}>
      <div className="flex items-center gap-3">
        <Link href="/admin/calendrier" aria-label="Retour au calendrier" className="rounded-lg p-3 text-muted-foreground hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Nouveau RDV</h1>
      </div>

      {/* Client */}
      <section className="flex flex-col gap-2">
        <Label>Client</Label>
        {client ? (
          <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{client.name}</p>
              <p className="truncate text-xs text-muted-foreground">{[client.phone, client.email].filter(Boolean).join(" · ")}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => {
              switchVehicles(null)
              setClientId(null)
            }}>
              Changer
            </Button>
          </div>
        ) : isNew ? (
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
            <Input className={fieldClass} placeholder="Nom et prénom" value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} />
            <Input className={fieldClass} placeholder="Téléphone" inputMode="tel" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} />
            <Input className={fieldClass} placeholder="E-mail (facultatif)" type="email" value={newClient.email} onChange={(e) => setNewClient({ ...newClient, email: e.target.value })} />
            <Button variant="ghost" size="sm" className="self-start" onClick={() => {
              setIsNew(false)
              switchVehicles(null)
              // L'adresse reprise appartient à cette personne : elle ne suit pas une autre fiche.
              if (address === props.defaultNewClient?.address) setAddress("")
            }}>
              Choisir une fiche existante
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Input className={fieldClass} placeholder="Nom, véhicule ou téléphone" value={search} onChange={(e) => setSearch(e.target.value)} />
            {matches.length > 0 && (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {matches.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => pickClient(c)} className="flex min-h-11 w-full flex-col justify-center px-3 py-2 text-left hover:bg-muted">
                      <span className="text-sm font-medium text-foreground">{c.name}</span>
                      {c.phone && <span className="text-xs text-muted-foreground">{c.phone}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="outline" className="self-start" onClick={() => setIsNew(true)}>
              + Nouveau client
            </Button>
          </div>
        )}
        {duplicate && (
          <Button variant="outline" size="sm" className="self-start" onClick={() => pickClient(props.clients.find((c) => c.id === duplicate.id) ?? { ...duplicate, phone: null, email: null, address: null })}>
            Choisir la fiche de {duplicate.name}
          </Button>
        )}
      </section>

      {/* Véhicule */}
      <section className="flex flex-col gap-2">
        <Label htmlFor="nb-gabarit">Véhicule</Label>
        {vehicleChoices.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {vehicleChoices.map((v, i) => (
              <button key={i} type="button" aria-pressed={picked === v} onClick={() => applyVehicle(v)} className={chipClass(picked === v)}>
                {vehicleLabel({ ...v, lastDate: null })}
                {v.plate ? ` · ${v.plate}` : ""}
              </button>
            ))}
            <button type="button" aria-pressed={!picked} onClick={() => picked && applyVehicle(null)} className={chipClass(!picked)}>
              Autre véhicule
            </button>
          </div>
        )}
        <select id="nb-gabarit" className={selectClass} value={vehicleTypeId ?? ""} onChange={(e) => setVehicleTypeId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Gabarit</option>
          {props.gabarits.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <Input className={fieldClass} placeholder="Marque" value={brand} onChange={(e) => typeVehicle(setBrand, e.target.value)} />
          <Input className={fieldClass} placeholder="Modèle" value={model} onChange={(e) => typeVehicle(setModel, e.target.value)} />
        </div>
      </section>

      {/* Prestation */}
      <section className="flex flex-col gap-2">
        <Label htmlFor="nb-service">Prestation</Label>
        {props.services.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune prestation active : ajoutez-en une dans vos prestations.</p>
        ) : (
          <select id="nb-service" className={selectClass} value={serviceId ?? ""} onChange={(e) => setServiceId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Choisir une prestation</option>
            {props.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        {picked?.last && picked.last.serviceId === serviceId && (
          <p className="text-sm text-muted-foreground">Dernière fois sur ce véhicule : {formatDateShort(picked.last.date)}</p>
        )}
        {props.options.length > 0 && (
          <div className="flex flex-col gap-1">
            {props.options.map((o) => (
              <label key={o.id} className="flex min-h-11 items-center gap-3 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={optionIds.includes(o.id)}
                  onChange={(e) => setOptionIds(e.target.checked ? [...optionIds, o.id] : optionIds.filter((x) => x !== o.id))}
                />
                <span className="flex-1">{o.name}</span>
                <span className="text-muted-foreground">+{formatPrice(o.priceCents)}</span>
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Date et heure */}
      <section className="flex flex-col gap-2">
        <Label htmlFor="nb-date">Date</Label>
        <Input id="nb-date" className={fieldClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        {day && day.booked.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Déjà prévu ce jour : {day.booked.map((b) => `${b.startTime}–${b.endTime} ${b.customerName}`).join(", ")}
          </p>
        )}
        <Label>Heure</Label>
        <div className="flex flex-wrap gap-2">
          {times.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setStartTime(t)
                setOtherTime(false)
              }}
              className={cn(
                "min-h-11 rounded-lg border px-3 text-sm font-medium",
                t === startTime ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              {t}
            </button>
          ))}
          <button type="button" onClick={() => setOtherTime(true)} className="min-h-11 rounded-lg border border-border bg-card px-3 text-sm text-foreground hover:bg-muted">
            Autre heure
          </button>
        </div>
        {freeSlots && freeSlots.length === 0 && <p className="text-sm text-muted-foreground">Aucun créneau libre ce jour-là : choisissez « Autre heure ».</p>}
        {otherTime && (
          <Input className={cn(fieldClass, "w-40")} type="time" step={900} value={startTime} onChange={(e) => setStartTime(e.target.value)} aria-label="Autre heure" />
        )}
      </section>

      {/* Lieu */}
      <section className="flex flex-col gap-2">
        <Label htmlFor="nb-address">Adresse</Label>
        {props.location.workshop && props.location.mobile && (
          <div className="flex rounded-lg border border-border p-0.5">
            {[
              { v: false, label: "Chez le client" },
              { v: true, label: "À l'atelier" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => setAtWorkshop(o.v)}
                className={cn("min-h-11 flex-1 rounded-md px-3 py-2 text-sm font-medium", atWorkshop === o.v ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        {atWorkshop ? (
          <p className="text-sm text-muted-foreground">À l&apos;atelier : {props.location.workshopAddress}</p>
        ) : (
          <Input id="nb-address" className={fieldClass} placeholder="Adresse du rendez-vous" value={address} onChange={(e) => setAddress(e.target.value)} />
        )}
      </section>

      <section className="flex flex-col gap-2">
        <Label htmlFor="nb-notes">Note (facultatif)</Label>
        <Textarea id="nb-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
      </section>

      <label className={cn("flex min-h-11 items-center gap-3 text-sm", hasEmail ? "text-foreground" : "text-muted-foreground")}>
        <input type="checkbox" className="size-4" disabled={!hasEmail} checked={sendEmail && hasEmail} onChange={(e) => setSendEmail(e.target.checked)} />
        Envoyer la confirmation par e-mail{!hasEmail && " (aucune adresse e-mail)"}
      </label>

      {/* Prix et avertissements */}
      <div className="rounded-xl border border-border bg-card p-4 text-sm">
        {preview ? (
          <div className="flex flex-col gap-1">
            <div className="flex justify-between">
              <span>{preview.serviceName}</span>
              <span>{formatPrice(preview.normalCents)}</span>
            </div>
            {preview.applied.map((a) => (
              <div key={a.name} className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>{a.name}</span>
                <span>−{formatPrice(a.discountCents)}</span>
              </div>
            ))}
            {preview.travelFeeCents > 0 && (
              <div className="flex justify-between">
                <span>Déplacement</span>
                <span>{formatPrice(preview.travelFeeCents)}</span>
              </div>
            )}
            {preview.warnings.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-amber-700 dark:text-amber-400">
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-muted-foreground">{previewError ?? "Total : calculé automatiquement."}</p>
        )}
      </div>

      {/* L104 : total et bouton fixés en bas sur téléphone, au-dessus des onglets (le « + » déborde dans le pb-6). */}
      <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+3.5rem)] z-30 flex flex-col gap-2 border-t border-border bg-card px-4 pt-3 pb-6 lg:static lg:rounded-xl lg:border lg:pb-4">
        {error && (
          <div role="alert" className="max-h-40 overflow-y-auto rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <p>{error}</p>
            {warnings && (
              <ul className="mt-1 list-disc pl-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="flex justify-between gap-3 text-base font-semibold text-foreground">
          <span>Total{preview ? ` · fin à ${preview.endTime}` : ""}</span>
          <span className="tabular-nums">{preview ? formatPrice(preview.totalCents) : "—"}</span>
        </div>
        {warnings ? (
          <Button size="lg" className="h-12" disabled={pending || Boolean(missing)} onClick={() => submit(true)}>
            {pending && <Loader2 className="size-4 animate-spin" />} Créer quand même
          </Button>
        ) : (
          <Button size="lg" className="h-12" disabled={pending || Boolean(missing)} onClick={() => submit(false)}>
            {pending && <Loader2 className="size-4 animate-spin" />} Créer le RDV
          </Button>
        )}
        {missing && <p className="text-center text-sm text-muted-foreground">{missing}</p>}
      </div>
    </div>
  )
}
