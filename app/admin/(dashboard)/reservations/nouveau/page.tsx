import Link from "next/link"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings, clients } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { getOptions, getServicePrices, getServices, getVehicleTypes } from "@/lib/booking/queries"
import { nextRoundTime } from "@/lib/booking/admin-booking"
import { buildClientVehicles, type PastItemRow } from "@/lib/admin/last-service"
import { withTenant } from "@/lib/tenant-link"
import { NewBookingForm } from "@/components/admin/new-booking-form"

export const metadata = { title: "Nouveau RDV" }
export const dynamic = "force-dynamic"

/** Date et heure locales (France) : le serveur peut tourner en UTC. */
function parisNow(): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00"
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` }
}

/**
 * L104 — écran « Nouveau RDV ». Tout est chargé côté serveur, scopé par l'entreprise de la session :
 * la recherche de client est instantanée dans le navigateur, et le serveur re-vérifie tout à la création.
 */
export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; client?: string; date?: string; time?: string }>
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
    date: pre.date && /^\d{4}-\d{2}-\d{2}$/.test(pre.date) ? pre.date : undefined,
    time: pre.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(pre.time) ? pre.time : undefined,
  }

  const [clientRows, vehicleTypes, services, options, prices, items] = await Promise.all([
    db
      .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, address: clients.address })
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
      .catch(() => []),
  ])

  const { date, time } = parisNow()
  // Prestations sans prix (« sur devis ») non proposées.
  const bookable = services
    .filter((s) => s.basePriceCents > 0 || prices.some((p) => p.serviceId === s.id && p.priceCents > 0))
    .map((s) => ({ id: s.id, name: s.name, basePriceCents: s.basePriceCents, durationMin: s.durationMin }))
  const activeServiceIds = new Set(bookable.map((s) => s.id))
  const rows: PastItemRow[] = items.flatMap((r) => (r.serviceId == null ? [] : [{ ...r, serviceId: r.serviceId }]))

  return (
    <NewBookingForm
      clients={clientRows.map((c) => ({ ...c, vehicles: buildClientVehicles(c, rows, activeServiceIds, date) }))}
      gabarits={vehicleTypes.map((v) => ({ id: v.id, name: v.name }))}
      services={bookable}
      options={options.filter((o) => o.priceCents > 0).map((o) => ({ id: o.id, name: o.name, priceCents: o.priceCents }))}
      prices={prices.map((p) => ({ serviceId: p.serviceId, vehicleTypeId: p.vehicleTypeId, priceCents: p.priceCents }))}
      defaultDate={date}
      defaultTime={nextRoundTime(time)}
      tenantParam={tenantParam ?? null}
      initial={initial}
    />
  )
}
