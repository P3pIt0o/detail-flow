import Link from "next/link"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings, clients } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { getOptions, getServicePrices, getServices, getVehicleTypes } from "@/lib/booking/queries"
import { getLocationConfig } from "@/lib/booking/location"
import { toPublicLocation } from "@/lib/booking/location-shared"
import { bookingOnlyClients, buildClientVehicles, todayIn, type ContactBookingRow, type PastItemRow } from "@/lib/admin/last-service"
import { getCompanyTimezone } from "@/lib/calendar-sync/store"
import { classifyMatch, normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"
import { withTenant } from "@/lib/tenant-link"
import { NewBookingForm } from "@/components/admin/new-booking-form"

export const metadata = { title: "Nouveau RDV" }
export const dynamic = "force-dynamic"

/**
 * L104 — écran « Nouveau RDV ». Tout est chargé côté serveur, scopé par l'entreprise de la session :
 * la recherche de client est instantanée dans le navigateur, et le serveur re-vérifie tout à la création.
 */
export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; client?: string; booking?: string; date?: string; time?: string }>
}) {
  const { tenant: tenantParam, ...pre } = await searchParams
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id

  const status = String(tenant.status ?? "").toUpperCase()
  if (status === "SUSPENDED" || status === "ARCHIVED") {
    return (
      <div className="mx-auto max-w-xl">
        <h1 className="text-2xl font-semibold text-foreground">Nouveau RDV</h1>
        <p className="mt-2 text-sm text-muted-foreground">Votre compte n&apos;est pas actif : réglez votre abonnement pour créer un RDV.</p>
        <Link
          href={withTenant("/admin/abonnement", tenantParam ?? null)}
          className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          Mon abonnement
        </Link>
      </div>
    )
  }

  // Pré-remplissage (« + », créneau de l'agenda, fiche client) : simples suggestions, revérifiées côté serveur.
  const id = (v?: string) => (v && /^\d{1,9}$/.test(v) ? Number(v) : undefined)
  const initial = {
    clientId: id(pre.client),
    bookingId: id(pre.booking),
    date: pre.date && /^\d{4}-\d{2}-\d{2}$/.test(pre.date) ? pre.date : undefined,
    time: pre.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(pre.time) ? pre.time : undefined,
  }

  let historyFailed = false
  const [clientRows, vehicleTypes, services, options, prices, items, locationConfig, timeZone] = await Promise.all([
    db
      .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, address: clients.address, updatedAt: clients.updatedAt })
      .from(clients)
      .where(eq(clients.companyId, companyId))
      .orderBy(desc(clients.updatedAt)),
    getVehicleTypes(companyId),
    getServices(companyId),
    getOptions(companyId),
    getServicePrices(companyId),
    // Lignes de réservation de CETTE entreprise (jointure bornée par companyId) : base des véhicules connus.
    db
      .select({
        bookingId: bookings.id,
        date: bookings.date,
        status: bookings.status,
        customerEmail: bookings.customerEmail,
        customerPhone: bookings.customerPhone,
        customerName: bookings.customerName,
        address: bookings.address,
        serviceId: bookingItems.serviceId,
        serviceName: bookingItems.serviceName,
        vehicleTypeId: bookingItems.vehicleTypeId,
        brand: bookingItems.vehicleBrand,
        model: bookingItems.vehicleModel,
        plate: bookingItems.vehiclePlate,
      })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(bookings.companyId, companyId))
      .catch((e) => {
        console.log("[l104] historique:", e instanceof Error ? e.message : e)
        historyFailed = true
        return []
      }),
    getLocationConfig(companyId),
    getCompanyTimezone(companyId),
  ])

  const date = todayIn(timeZone)
  // Prestations sans prix (« sur devis ») non proposées.
  const bookable = services
    .filter((s) => s.basePriceCents > 0 || prices.some((p) => p.serviceId === s.id && p.priceCents > 0))
    .map((s) => ({ id: s.id, name: s.name, basePriceCents: s.basePriceCents, durationMin: s.durationMin }))
  const activeServiceIds = new Set(bookable.map((s) => s.id))

  // Lignes indexées par e-mail et téléphone : une seule passe, puis seules les lignes du client sont examinées.
  const byEmail = new Map<string, PastItemRow[]>()
  const byPhone = new Map<string, PastItemRow[]>()
  const push = (m: Map<string, PastItemRow[]>, k: string | null, r: PastItemRow) => {
    if (!k) return
    const list = m.get(k)
    if (list) list.push(r)
    else m.set(k, [r])
  }
  for (const r of items) {
    if (r.serviceId == null) continue
    const row: PastItemRow = { ...r, serviceId: r.serviceId }
    push(byEmail, normalizeEmail(r.customerEmail), row)
    push(byPhone, normalizePhone(r.customerPhone), row)
  }
  const vehiclesOf = (c: { email: string | null; phone: string | null }) => {
    const mine = new Set([...(byEmail.get(normalizeEmail(c.email) ?? "") ?? []), ...(byPhone.get(normalizePhone(c.phone) ?? "") ?? [])])
    return buildClientVehicles(c, [...mine], activeServiceIds, date)
  }

  // Fiches enregistrées + clients connus seulement par leurs réservations, les plus récents d'abord.
  const contacts: ContactBookingRow[] = items
  const fromBookings = bookingOnlyClients(clientRows, contacts)
  const choices = [
    ...clientRows.map((c) => ({
      key: `c:${c.id}`,
      ref: { id: c.id } as { id: number } | { bookingId: number },
      name: c.name,
      phone: c.phone,
      email: c.email,
      address: c.address,
      // Créer un RDV ne modifie pas la fiche : sa dernière réservation compte aussi.
      recency: [
        c.updatedAt ? new Date(c.updatedAt).toISOString().slice(0, 10) : "",
        ...(byEmail.get(normalizeEmail(c.email) ?? "") ?? []).map((r) => r.date),
        ...(byPhone.get(normalizePhone(c.phone) ?? "") ?? []).map((r) => r.date),
      ].reduce((a, b) => (b > a && b <= date ? b : a)),
    })),
    ...fromBookings.map((c) => ({
      key: `b:${c.bookingId}`,
      ref: { bookingId: c.bookingId } as { id: number } | { bookingId: number },
      name: c.name,
      phone: c.phone,
      email: c.email,
      address: c.address,
      recency: c.date,
    })),
  ]
    .sort((a, b) => b.recency.localeCompare(a.recency))
    .map((c) => ({ ...c, vehicles: vehiclesOf(c) }))

  // « Prendre rendez-vous » depuis une fiche : enregistrée (?client=) ou issue d'une réservation (?booking=).
  let initialKey = initial.clientId ? `c:${initial.clientId}` : undefined
  if (!initialKey && initial.bookingId) {
    const derived = fromBookings.find((c) => c.bookingIds.includes(initial.bookingId!))
    const row = items.find((r) => r.bookingId === initial.bookingId)
    const record = row
      ? clientRows.find((c) => classifyMatch({ email: normalizeEmail(row.customerEmail), phone: normalizePhone(row.customerPhone) }, c) === "match")
      : undefined
    initialKey = derived ? `b:${derived.bookingId}` : record ? `c:${record.id}` : undefined
  }

  return (
    <NewBookingForm
      clients={choices}
      gabarits={vehicleTypes.map((v) => ({ id: v.id, name: v.name }))}
      services={bookable}
      options={options.filter((o) => o.priceCents > 0).map((o) => ({ id: o.id, name: o.name, priceCents: o.priceCents }))}
      prices={prices.map((p) => ({ serviceId: p.serviceId, vehicleTypeId: p.vehicleTypeId, priceCents: p.priceCents }))}
      location={toPublicLocation(locationConfig)}
      defaultDate={date}
      historyFailed={historyFailed}
      tenantParam={tenantParam ?? null}
      initial={{ key: initialKey, date: initial.date, time: initial.time }}
    />
  )
}
