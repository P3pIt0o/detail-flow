import type { Metadata } from "next"
import Link from "next/link"
import { CalendarPlus, Mail, MessageSquare, Phone } from "lucide-react"
import { eq } from "drizzle-orm"
import { requireCompanyMember } from "@/lib/admin"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { todayInTimezone } from "@/lib/admin/queries"
import { countRebookClients, findClientRecordId, getRebookList, newBookingPath, rebookMessage } from "@/lib/admin/rebook"
import { formatDateShort } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"

export const metadata: Metadata = { title: "À relancer" }
export const dynamic = "force-dynamic"

const btn =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors md:flex-none md:px-5"
const btnMain = `${btn} border-primary bg-primary text-primary-foreground hover:bg-primary/90`
const btnSecondary = `${btn} border-border text-foreground hover:bg-muted`

/**
 * L106 : véhicules dont le rythme habituel est dépassé, sans rendez-vous à venir.
 * Lecture seule, aucun envoi automatique. `companyId` vient UNIQUEMENT de la session.
 */
export default async function ARelancerPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: company } = await requireCompanyMember()
  const { tenant: tenantParam } = await searchParams
  const today = todayInTimezone(company.timezone ?? "Europe/Paris")
  const items = await getRebookList(company.id, today)

  // « Prendre rendez-vous » : l'écran admin « Nouveau RDV », client présélectionné.
  const records = items.length
    ? await db
        .select({ id: clients.id, email: clients.email, phone: clients.phone })
        .from(clients)
        .where(eq(clients.companyId, company.id))
    : []
  const companyName = company.name || "votre detailer"
  const clientCount = countRebookClients(items)

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">À relancer</h1>
        <p className="text-sm text-muted-foreground">
          {items.length > 0
            ? `${clientCount} ${clientCount > 1 ? "clients à recontacter" : "client à recontacter"}, selon la fréquence habituelle de leur véhicule.`
            : "Personne à relancer pour le moment."}
        </p>
      </header>

      {items.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          Personne à relancer : vos clients ont un rendez-vous à venir ou ne sont pas encore dus.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((i) => {
            const phone = i.phone?.replace(/[^\d+]/g, "") || null
            const body = rebookMessage(i.vehicle, companyName)
            const message = phone
              ? `sms:${phone}?body=${encodeURIComponent(body)}`
              : i.email
                ? `mailto:${i.email}?subject=${encodeURIComponent("Votre prochain rendez-vous")}&body=${encodeURIComponent(body)}`
                : null
            const every = i.intervalDays === 1 ? "chaque jour" : `tous les ${i.intervalDays} jours environ`
            return (
              <li
                key={`${i.clientKey}|${i.vehicleKey}`}
                className="rounded-2xl border border-border bg-card p-4 md:flex md:items-center md:justify-between md:gap-4"
              >
                <div className="min-w-0">
                  <p className="text-base font-bold text-foreground">{i.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {[i.vehicle, `dernière visite le ${formatDateShort(i.lastVisit)}`, every].filter(Boolean).join(" · ")}
                    {i.daysLate > 0 ? ` · en retard de ${i.daysLate} j` : ""}
                  </p>
                  {i.bookingId > 0 ? (
                    <Link
                      href={withTenant(`/admin/clients/reservation/${i.bookingId}`, tenantParam ?? null)}
                      className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      Ouvrir la fiche client
                    </Link>
                  ) : null}
                </div>
                <div className="mt-3 flex flex-wrap gap-2 md:mt-0 md:shrink-0">
                  <Link
                    href={withTenant(newBookingPath(findClientRecordId(i.clientKey, records, i.phone), i.bookingId), tenantParam ?? null)}
                    className={`${btnMain} basis-full md:basis-auto`}
                  >
                    <CalendarPlus className="size-4" aria-hidden="true" />
                    Prendre rendez-vous
                  </Link>
                  {phone ? (
                    <a href={`tel:${phone}`} className={btnSecondary}>
                      <Phone className="size-4" aria-hidden="true" />
                      Appeler
                    </a>
                  ) : null}
                  {message ? (
                    <a href={message} className={btnSecondary}>
                      {phone ? <MessageSquare className="size-4" aria-hidden="true" /> : <Mail className="size-4" aria-hidden="true" />}
                      Message
                    </a>
                  ) : null}
                  {!phone && !message ? (
                    <p className="self-center text-sm text-muted-foreground">Pas de coordonnées : complétez la fiche client.</p>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
