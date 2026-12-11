import { notFound } from "next/navigation"
import ReservationPaymentPage from "@/app/(site)/reservation/paiement/[bookingId]/page"
import { BookingLinkFooter } from "@/components/booking-link/booking-link-home"
import { BookingLinkLegal } from "@/components/booking-link/booking-link-legal"
import { getCurrentTenant } from "@/lib/tenant"
import { getPublicContact } from "@/lib/public-contact"

export const dynamic = "force-dynamic"

/**
 * L108 — Paiement d'une réservation faite depuis le lien `/r/<slug>` : même page
 * (montant relu en base, borné au tenant de la requête), sans quitter le tunnel.
 * Le retour Stripe revient sous `/r/<slug>/paiement/<id>/retour` (drapeau serveur).
 * Ici seulement : pas de marge pour le menu du site, et lien légal sous le paiement.
 */
export default async function BookingLinkPaymentPage(props: {
  params: Promise<{ slug: string; bookingId: string }>
  searchParams: Promise<{ ref?: string }>
}) {
  const { slug } = await props.params
  const tenant = await getCurrentTenant()
  if (!tenant || tenant.slug !== slug) notFound()
  const contact = await getPublicContact()
  const name = contact.name ?? tenant.name

  return (
    <>
      <div className="[&>section]:min-h-0 [&>section]:pb-0 [&>section]:pt-8">
        <ReservationPaymentPage params={props.params} searchParams={props.searchParams} />
      </div>
      <div className="mx-auto max-w-2xl px-4 pt-3 text-center">
        <BookingLinkLegal
          info={{
            companyName: name,
            cgv: tenant.cgv?.trim() ?? "",
            editor: { name, address: contact.address, phone: contact.phone, email: contact.email },
          }}
        />
      </div>
      <BookingLinkFooter />
    </>
  )
}
