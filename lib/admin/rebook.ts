/**
 * L106 — Véhicules « à relancer » (repris de GroomFlow L164, adapté au detailing).
 *
 * Un véhicule est identifié par sa plaque (normalisée), sinon par marque + modèle,
 * pour un même client (e-mail, sinon téléphone : même clé que la relance de
 * l'accueil). Son rythme habituel est l'écart MÉDIAN entre ses visites terminées ;
 * avec une seule visite, on garde le seuil déjà en place (60 jours). Un véhicule
 * qui a déjà un rendez-vous à venir n'est pas proposé.
 *
 * Lecture seule : aucun message n'est envoyé (liens `tel:` / `sms:` côté écran).
 * SÉCURITÉ : la requête filtre `bookings.companyId` ; `booking_items` n'est lue
 * qu'à travers une réservation déjà filtrée. Le `companyId` vient de l'appelant
 * (résolu côté serveur par `requireCompanyMember()`).
 */
import { sql, type SQL } from "drizzle-orm"
import { RELAUNCH_AFTER_DAYS } from "@/lib/admin/today"

/** Repli sans historique suffisant : le seuil déjà utilisé par l'accueil et la fiche client. */
export const REBOOK_DEFAULT_DAYS = RELAUNCH_AFTER_DAYS

export type RebookRow = {
  clientKey: string
  /** Plaque normalisée, sinon « marque modèle » ; vide si la réservation ne précise pas le véhicule. */
  vehicleKey: string
  name: string
  phone: string | null
  email: string | null
  vehicle: string | null
  /** Dates (AAAA-MM-JJ) des visites terminées. */
  visits: string[]
  hasUpcoming: boolean
  /** Dernier rendez-vous passé non annulé et non clôturé : la visite a probablement eu lieu. */
  pendingDate?: string
  /** Dernière réservation terminée (ancre de la fiche client). */
  bookingId: number
}

/** Un véhicule d'une réservation, tel que lu en base. */
export type RebookEntry = {
  bookingId: number
  date: string
  status: string
  name: string
  phone: string | null
  email: string | null
  brand: string | null
  model: string | null
  plate: string | null
}

/** Chiffres seuls, +33 / 0033 ramenés à 0. */
function phoneKey(value: string | null | undefined): string {
  const raw = (value ?? "").trim()
  const digits = raw.replace(/[^0-9]/g, "")
  if (raw.startsWith("+33")) return `0${digits.slice(2).replace(/^0/, "")}`
  if (digits.startsWith("0033")) return `0${digits.slice(4).replace(/^0/, "")}`
  return digits
}

const emailKey = (value: string | null | undefined) => (value ?? "").trim().toLowerCase()
const plateKey = (value: string | null | undefined) => (value ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase()
const modelName = (e: RebookEntry) => [e.brand, e.model].map((s) => (s ?? "").trim()).filter(Boolean).join(" ")

/**
 * Regroupe les réservations par client puis par véhicule.
 * Client : e-mail ; une saisie avec le seul téléphone rejoint le client connu par e-mail
 * sous ce numéro. Véhicule : plaque ; une saisie sans plaque rejoint le ou les véhicules
 * de même marque et modèle qui en ont une (prudence : mieux vaut ne pas relancer à tort).
 */
export function groupRebookRows(entries: RebookEntry[], today: string): RebookRow[] {
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.bookingId - a.bookingId)
  const emailByPhone = new Map<string, string>()
  for (const e of sorted) {
    const phone = phoneKey(e.phone)
    const email = emailKey(e.email)
    if (email && phone.length >= 6 && !emailByPhone.has(phone)) emailByPhone.set(phone, email)
  }
  const clientOf = (e: RebookEntry) => emailKey(e.email) || emailByPhone.get(phoneKey(e.phone)) || phoneKey(e.phone)

  const plates = new Map<string, Set<string>>()
  for (const e of sorted) {
    const plate = plateKey(e.plate)
    if (!plate || !modelName(e)) continue
    const k = JSON.stringify([clientOf(e), modelName(e).toLowerCase()])
    plates.set(k, (plates.get(k) ?? new Set<string>()).add(plate))
  }

  const groups = new Map<string, RebookRow>()
  for (const e of sorted) {
    const clientKey = clientOf(e)
    if (!clientKey) continue
    const plate = plateKey(e.plate)
    const model = modelName(e)
    const known = plates.get(JSON.stringify([clientKey, model.toLowerCase()]))
    const vehicleKeys = plate ? [plate] : known ? [...known] : [model.toLowerCase()]
    for (const vehicleKey of vehicleKeys) {
      const k = JSON.stringify([clientKey, vehicleKey])
      let row = groups.get(k)
      if (!row) {
        row = { clientKey, vehicleKey, name: "", phone: null, email: null, vehicle: null, visits: [], hasUpcoming: false, bookingId: 0 }
        groups.set(k, row)
      }
      // Lignes lues de la plus récente à la plus ancienne : la première valeur gagne.
      row.vehicle ??= model || e.plate?.trim() || null
      if (e.status === "completed") {
        row.name ||= e.name
        row.phone ??= e.phone?.trim() || null
        row.email ??= e.email?.trim() || null
        row.bookingId ||= e.bookingId
        if (!row.visits.includes(e.date)) row.visits.push(e.date)
      } else if (e.date >= today) {
        row.hasUpcoming = true
      } else {
        row.pendingDate ??= e.date
      }
    }
  }
  return [...groups.values()]
}

export type RebookItem = Omit<RebookRow, "visits" | "hasUpcoming" | "pendingDate"> & {
  lastVisit: string
  intervalDays: number
  /** Faux : pas assez de visites, `intervalDays` n'est que le seuil par défaut. */
  hasHabit: boolean
  dueDate: string
  /** Jours écoulés depuis la date prévue (0 = dû aujourd'hui). */
  daysLate: number
}

const DAY_MS = 86_400_000
const toTime = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`)
const addDays = (ymd: string, days: number) => new Date(toTime(ymd) + days * DAY_MS).toISOString().slice(0, 10)

/** Écart médian (jours) entre visites distinctes ; null sous deux visites. */
export function medianIntervalDays(dates: string[]): number | null {
  const sorted = Array.from(new Set(dates)).sort()
  if (sorted.length < 2) return null
  const gaps = sorted.slice(1).map((d, i) => Math.round((toTime(d) - toTime(sorted[i])) / DAY_MS)).sort((a, b) => a - b)
  const mid = Math.floor(gaps.length / 2)
  return gaps.length % 2 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2)
}

/** Rythme affiché : le seuil par défaut n'est jamais présenté comme l'habitude du client. */
export function rebookRhythm({ hasHabit, intervalDays }: { hasHabit: boolean; intervalDays: number }): string {
  if (!hasHabit) return `rythme pas encore connu : rappel après ${intervalDays} jours`
  return intervalDays === 1 ? "chaque jour" : `tous les ${intervalDays} jours environ`
}

/** Les plus en retard d'abord ; exclut « jamais venu », « déjà réservé » et « pas encore dû ». */
export function buildRebookList(rows: RebookRow[], today: string): RebookItem[] {
  // Un rendez-vous à venir sans véhicule précisé couvre tous les véhicules du client (prudence).
  const bookedClients = new Set(rows.filter((r) => r.hasUpcoming && r.vehicleKey === "").map((r) => r.clientKey))
  // Une visite sans véhicule précisé a pu concerner n'importe lequel : elle repousse tous
  // les véhicules du client et ne forme un « véhicule » à part que s'il n'en a aucun autre.
  const keyless = new Map(rows.filter((r) => r.vehicleKey === "").map((r) => [r.clientKey, r]))
  const withVehicle = new Set(rows.filter((r) => r.vehicleKey !== "" && r.visits.length > 0).map((r) => r.clientKey))
  const latest = (dates: (string | undefined)[]) => dates.filter((d): d is string => Boolean(d)).sort().at(-1)!
  return rows
    .flatMap((r) => {
      if (r.hasUpcoming || bookedClients.has(r.clientKey) || r.visits.length === 0) return []
      if (r.vehicleKey === "" && withVehicle.has(r.clientKey)) return []
      const other = keyless.get(r.clientKey)
      const lastVisit = latest([...r.visits, ...(other?.visits ?? [])])
      const habit = medianIntervalDays(r.visits)
      const intervalDays = habit ?? REBOOK_DEFAULT_DAYS
      // Ligne sans véhicule : le rendez-vous non clôturé de n'importe quel véhicule du client compte.
      const pending = r.vehicleKey === "" ? rows.filter((o) => o.clientKey === r.clientKey).map((o) => o.pendingDate) : [r.pendingDate, other?.pendingDate]
      const dueDate = addDays(latest([lastVisit, ...pending]), intervalDays)
      if (dueDate > today) return []
      const { visits: _v, hasUpcoming: _h, pendingDate: _p, ...rest } = r
      return [{ ...rest, lastVisit, intervalDays, hasHabit: habit !== null, dueDate,daysLate: Math.round((toTime(today) - toTime(dueDate)) / DAY_MS) }]
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name, "fr"))
}

/** Fiche client d'une ligne « à relancer » : clé (e-mail, sinon téléphone), puis téléphone connu. */
export function findClientRecordId(
  clientKey: string,
  records: { id: number; email: string | null; phone: string | null }[],
  phone?: string | null,
): number | null {
  if (!clientKey) return null
  const byKey = records.find((c) => (emailKey(c.email) || phoneKey(c.phone)) === clientKey)
  const wanted = phoneKey(phone)
  return (byKey ?? (wanted ? records.find((c) => phoneKey(c.phone) === wanted) : undefined))?.id ?? null
}

/** Nombre de CLIENTS à recontacter (un client avec deux véhicules compte pour un). */
export const countRebookClients = (items: { clientKey: string }[]) => new Set(items.map((i) => i.clientKey)).size

/**
 * Écran « Nouveau RDV » de l'admin : client présélectionné quand sa fiche existe, sinon
 * coordonnées reprises de sa dernière réservation (client venu par la réservation en ligne).
 */
export const newBookingPath = (clientId: number | null, bookingId?: number) =>
  clientId != null
    ? `/admin/reservations/nouveau?client=${clientId}`
    : bookingId
      ? `/admin/reservations/nouveau?booking=${bookingId}`
      : "/admin/reservations/nouveau"

export type BookingPrefill = { name: string; phone: string; email: string; address: string }

/** Coordonnées d'une réservation, UNIQUEMENT si elle appartient à l'entreprise `companyId`. */
export async function getBookingPrefill(companyId: number, bookingId: string | undefined): Promise<BookingPrefill | null> {
  if (!bookingId || !/^\d{1,9}$/.test(bookingId)) return null
  const { db } = await import("@/lib/db")
  const result = await db.execute(sql`
    select "customerName" as name, "customerPhone" as phone, "customerEmail" as email, address
    from bookings where id = ${Number(bookingId)} and "companyId" = ${companyId}`)
  const row = (result as unknown as { rows: Record<keyof BookingPrefill, string | null>[] }).rows[0]
  if (!row) return null
  return { name: row.name ?? "", phone: row.phone ?? "", email: row.email ?? "", address: row.address ?? "" }
}

/** SMS prérempli : le detailer le relit et l'envoie depuis son téléphone. */
export function rebookMessage(vehicle: string | null, companyName: string): string {
  const what = vehicle?.trim() ? `votre ${vehicle.trim()}` : "votre véhicule"
  return `Bonjour, c'est bientôt le moment du prochain entretien de ${what}. Souhaitez-vous que nous fixions un rendez-vous ? Merci, ${companyName.trim()}`
}

/**
 * Un objet JSON par véhicule de réservation (tableau `jsonb`), filtré par `companyId` ;
 * le regroupement est fait par `groupRebookRows`.
 * Colonnes optionnelles (`vehiclePlate`) lues via `to_jsonb(...)` : jamais d'erreur si absentes.
 */
export function rebookRowsSql(companyId: number): SQL {
  return sql`(
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (
      select bk.id as "bookingId", to_char(bk.date, 'YYYY-MM-DD') as date, bk.status,
        bk."customerName" as name, bk."customerPhone" as phone, bk."customerEmail" as email,
        i."vehicleBrand" as brand, i."vehicleModel" as model, to_jsonb(i)->>'vehiclePlate' as plate
      from bookings bk
      left join booking_items i on i."bookingId" = bk.id
      where bk."companyId" = ${companyId} and bk."isDemoData" = false
        and bk.status in ('completed', 'confirmed', 'pending_deposit')
    ) r
  )`
}

/** Liste « à relancer » du tenant (une requête). */
export async function getRebookList(companyId: number, today: string): Promise<RebookItem[]> {
  // Import tardif : la logique pure ci-dessus reste testable sans base.
  const { db } = await import("@/lib/db")
  const result = await db.execute(sql`select ${rebookRowsSql(companyId)} as data`)
  const rows = (result as unknown as { rows: { data: RebookEntry[] | null }[] }).rows[0]?.data ?? []
  return buildRebookList(groupRebookRows(rows, today), today)
}
