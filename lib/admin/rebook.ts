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
  /** Dernière réservation terminée (ancre de la fiche client). */
  bookingId: number
}

export type RebookItem = Omit<RebookRow, "visits" | "hasUpcoming"> & {
  lastVisit: string
  intervalDays: number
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

/** Les plus en retard d'abord ; exclut « jamais venu », « déjà réservé » et « pas encore dû ». */
export function buildRebookList(rows: RebookRow[], today: string): RebookItem[] {
  // Un rendez-vous à venir sans véhicule précisé couvre tous les véhicules du client (prudence).
  const bookedClients = new Set(rows.filter((r) => r.hasUpcoming && r.vehicleKey === "").map((r) => r.clientKey))
  return rows
    .flatMap((r) => {
      if (r.hasUpcoming || bookedClients.has(r.clientKey) || r.visits.length === 0) return []
      const lastVisit = Array.from(r.visits).sort().at(-1)!
      const intervalDays = medianIntervalDays(r.visits) ?? REBOOK_DEFAULT_DAYS
      const dueDate = addDays(lastVisit, intervalDays)
      if (dueDate > today) return []
      const { visits: _v, hasUpcoming: _h, ...rest } = r
      return [{ ...rest, lastVisit, intervalDays, dueDate, daysLate: Math.round((toTime(today) - toTime(dueDate)) / DAY_MS) }]
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name, "fr"))
}

/** Fiche client correspondant à une ligne « à relancer » (même clé : e-mail, sinon téléphone). */
export function findClientRecordId(
  clientKey: string,
  records: { id: number; email: string | null; phone: string | null }[],
): number | null {
  if (!clientKey) return null
  const match = records.find((c) => (c.email?.trim().toLowerCase() || (c.phone ?? "").replace(/[^0-9]/g, "")) === clientKey)
  return match?.id ?? null
}

/** Écran « Nouveau RDV » de l'admin, client présélectionné quand sa fiche existe. */
export const newBookingPath = (clientId: number | null) =>
  clientId == null ? "/admin/reservations/nouveau" : `/admin/reservations/nouveau?client=${clientId}`

/** SMS prérempli : le detailer le relit et l'envoie depuis son téléphone. */
export function rebookMessage(vehicle: string | null, companyName: string): string {
  const what = vehicle?.trim() ? `votre ${vehicle.trim()}` : "votre véhicule"
  return `Bonjour, c'est bientôt le moment du prochain entretien de ${what}. Souhaitez-vous que nous fixions un rendez-vous ? Merci, ${companyName.trim()}`
}

/**
 * Une ligne JSON par véhicule de client (tableau `jsonb`), filtrée par `companyId`.
 * Colonnes optionnelles (`vehiclePlate`) lues via `to_jsonb(...)` : jamais d'erreur si absentes.
 */
export function rebookRowsSql(companyId: number, today: string): SQL {
  return sql`(
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (
      select v.client_key as "clientKey", v.vehicle_key as "vehicleKey",
        coalesce((array_agg(v.name order by v.date desc, v.id desc) filter (where v.status = 'completed'))[1], '') as name,
        (array_agg(v.phone order by v.date desc, v.id desc) filter (where v.status = 'completed'))[1] as phone,
        (array_agg(v.email order by v.date desc, v.id desc) filter (where v.status = 'completed'))[1] as email,
        (array_agg(v.vehicle order by v.date desc, v.id desc) filter (where v.vehicle is not null))[1] as vehicle,
        coalesce(array_agg(distinct to_char(v.date, 'YYYY-MM-DD')) filter (where v.status = 'completed'), '{}') as visits,
        coalesce(bool_or(v.date >= ${today}::date and v.status in ('confirmed', 'pending_deposit')), false) as "hasUpcoming",
        coalesce((array_agg(v.id order by v.date desc, v.id desc) filter (where v.status = 'completed'))[1], 0) as "bookingId"
      from (
        select bk.id, bk.date, bk.status,
          bk."customerName" as name, nullif(btrim(bk."customerPhone"), '') as phone, nullif(btrim(bk."customerEmail"), '') as email,
          coalesce(nullif(lower(btrim(bk."customerEmail")), ''), regexp_replace(coalesce(bk."customerPhone", ''), '[^0-9]', '', 'g')) as client_key,
          coalesce(
            nullif(lower(regexp_replace(coalesce(to_jsonb(i)->>'vehiclePlate', ''), '[^A-Za-z0-9]', '', 'g')), ''),
            nullif(lower(btrim(concat_ws(' ', nullif(btrim(i."vehicleBrand"), ''), nullif(btrim(i."vehicleModel"), '')))), ''),
            ''
          ) as vehicle_key,
          coalesce(
            nullif(btrim(concat_ws(' ', nullif(btrim(i."vehicleBrand"), ''), nullif(btrim(i."vehicleModel"), ''))), ''),
            nullif(btrim(to_jsonb(i)->>'vehiclePlate'), '')
          ) as vehicle
        from bookings bk
        left join booking_items i on i."bookingId" = bk.id
        where bk."companyId" = ${companyId} and bk."isDemoData" = false
          and bk.status in ('completed', 'confirmed', 'pending_deposit')
      ) v
      where v.client_key <> ''
      group by v.client_key, v.vehicle_key
    ) r
  )`
}

/** Liste « à relancer » du tenant (une requête). */
export async function getRebookList(companyId: number, today: string): Promise<RebookItem[]> {
  // Import tardif : la logique pure ci-dessus reste testable sans base.
  const { db } = await import("@/lib/db")
  const result = await db.execute(sql`select ${rebookRowsSql(companyId, today)} as data`)
  const rows = (result as unknown as { rows: { data: RebookRow[] | null }[] }).rows[0]?.data ?? []
  return buildRebookList(rows, today)
}
