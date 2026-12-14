import Link from "next/link"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { zonedNow } from "@/lib/admin/agenda"
import { getOptions, getServices, getVehicleTypes } from "@/lib/booking/queries"
import { getLocationConfig } from "@/lib/booking/location"
import { formatWorkshopAddress, toPublicLocation } from "@/lib/booking/location-shared"
import { minutesToTime } from "@/lib/booking/slot-times"
import { isValidIsoDate, nextRoundTime } from "@/lib/booking/admin-booking"
import { NewBookingForm } from "@/components/admin/new-booking-form"
import { getBookingPrefill } from "@/lib/admin/rebook"
import { clientVehicleChoices, getPastItemRows, homeAddress } from "@/lib/admin/last-service"

export const metadata = { title: "Nouveau RDV" }
export const dynamic = "force-dynamic"

/**
 * L103 — écran « Nouveau RDV ». Tout est chargé côté serveur en un seul aller, scopé par l'entreprise de la session.
 * `?date=` et `?time=` (créneau touché dans l'agenda) ne sont que des suggestions : le serveur revérifie tout.
 */
export default async function NewBookingPage({ searchParams }: { searchParams: Promise<{ date?: string; time?: string; client?: string; booking?: string }> }) {
  const pre = await searchParams
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id

  if (tenant.status === "SUSPENDED" || tenant.status === "ARCHIVED") {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6">
        <h1 className="text-2xl font-bold text-foreground">Nouveau RDV</h1>
        <p className="mt-2 text-sm text-muted-foreground">Votre compte n&apos;est pas actif : réglez votre abonnement pour créer un RDV.</p>
        <Link href="/admin/abonnement" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
          Mon abonnement
        </Link>
      </div>
    )
  }

  const [clientRows, gabarits, services, options, locationConfig, pastRows] =await Promise.all([
    db
      .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, address: clients.address })
      .from(clients)
      .where(eq(clients.companyId, companyId))
      .orderBy(desc(clients.updatedAt)),
    getVehicleTypes(companyId),
    getServices(companyId),
    getOptions(companyId),
    getLocationConfig(companyId),
    getPastItemRows(companyId),
  ])
  const location = toPublicLocation(locationConfig)

  // L106 : `?client=` n'est retenu que s'il figure parmi les fiches de CETTE entreprise ;
  // `?booking=` (client sans fiche) est relu en base avec le même filtre `companyId`.
  const defaultClientId = clientRows.find((c) => String(c.id) === pre.client)?.id ?? null
  const found = defaultClientId == null ? await getBookingPrefill(companyId, pre.booking) : null
  const prefill = found && { ...found, address: homeAddress(found.address, formatWorkshopAddress(locationConfig)) ?? "" }

  // L104 : véhicules déjà vus, par fiche ; l'id 0 est le client sans fiche repris de `?booking=`.
  const vehicles = clientVehicleChoices(
    prefill ? [...clientRows, { id: 0, email: prefill.email, phone: prefill.phone }] : clientRows,
    pastRows,
    new Set(services.map((s) => s.id)),
  )

  const now = zonedNow(tenant.timezone)
  const date = isValidIsoDate(pre.date) ? pre.date : now.date
  const time = pre.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(pre.time) ? pre.time : nextRoundTime(minutesToTime(now.minutes))

  return (
    <NewBookingForm
      clients={clientRows}
      vehicles={vehicles}
      gabarits={gabarits.map((g) => ({ id: g.id, name: g.name }))}
      services={services.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin }))}
      options={options.map((o) => ({ id: o.id, name: o.name, priceCents: o.priceCents }))}
      location={{ mobile: location.mobile, workshop: location.workshop, workshopAddress: location.workshopAddress }}
      defaultDate={date}
      defaultTime={time}
      defaultClientId={defaultClientId}
      defaultNewClient={prefill}
    />
  )
}
