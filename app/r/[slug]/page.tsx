import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { getCurrentTenant } from "@/lib/tenant"
import { getPublicationFlags } from "@/lib/company/publication"
import { isEmbedBlocked, usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { isOnlineBookingOpen } from "@/lib/booking/online-booking-access"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadBookingReferenceData, loadPublicLocation, resolveTenantPaymentPlan } from "@/lib/booking/page-data"
import { getPublicContact } from "@/lib/public-contact"
import { withTenant } from "@/lib/tenant-link"
import { bookingLinkImageSrc, hasCgv, readBookingLinkSettings } from "@/lib/booking-link/settings"
import { buildLinkServiceCards, groupLinkServices, linkPlaceLabel, linkSocials } from "@/lib/booking-link/view"
import { BookingLinkFooter, BookingLinkHome, BookingLinkIdentity } from "@/components/booking-link/booking-link-home"
import { BookingLinkService, servicePlaceLabel } from "@/components/booking-link/booking-link-service"
import { BookingLinkLegal } from "@/components/booking-link/booking-link-legal"
import { BookingV2 } from "@/components/booking-v2/booking-v2"
import { hasLineDiscounts, withServiceKinds } from "@/lib/booking/line-discounts"

// Données de référence en direct de la base : toujours à jour.
export const dynamic = "force-dynamic"

/**
 * L108 — Lien de réservation `/r/<slug>` (et widget `?embed=1`, même rendu).
 * Sans `?service=` (ou prestation absente du lien) : page d'accueil et liste.
 * Avec `?service=<id>` d'une prestation affichée sur le lien : parcours en 3 étapes
 * du moteur existant (BookingV2, mode tunnel). Aucun lien vers le site du detailer.
 */
export default async function BookingLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ service?: string; embed?: string }>
}) {
  const { slug } = await params
  const { service, embed } = await searchParams
  const isEmbed = embed === "1"

  // Le layout a déjà vérifié chemin = tenant de la requête ; revérifié ici (défense en profondeur).
  const tenant = await getCurrentTenant()
  if (!tenant || tenant.slug !== slug) notFound()

  // Spirit ACS et Rozan (tunnel historique) : renvoyés vers leur page de réservation actuelle.
  if (usesLegacyBookingWizard(tenant.customSiteKey)) {
    const onOwnHost = (await headers()).get("x-tenant-kind") === "tenant"
    const target = onOwnHost ? "/reservation" : withTenant("/reservation", slug)
    redirect(isEmbed ? `${target}${target.includes("?") ? "&" : "?"}embed=1` : target)
  }

  if (isEmbed && isEmbedBlocked(tenant.customSiteKey, tenant.status, await getPublicationFlags(tenant.id))) notFound()

  const settings = readBookingLinkSettings(tenant.siteContent, tenant.id)
  const [contact, location, data, canBook] = await Promise.all([
    getPublicContact(),
    loadPublicLocation(),
    loadBookingReferenceData(),
    canUseFeature(tenant.id, "online_booking"),
  ])

  const name = contact.name ?? tenant.name
  const logoSrc = settings.logoUrl
    ? bookingLinkImageSrc(slug, "logo", settings.logoUrl)
    : tenant.logoUrl
      ? `/api/company-logo?company=${encodeURIComponent(slug)}`
      : null
  const phone = settings.showPhone && contact.phone && contact.phoneRaw ? { display: contact.phone, raw: contact.phoneRaw } : null

  // Réservation fermée ou vacances : en-tête, message et téléphone, aucun lien.
  if (!isOnlineBookingOpen(tenant, canBook) || data.settings.vacationMode) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 pt-6">
        <BookingLinkIdentity name={name} logoSrc={logoSrc} />
        <div className="mt-6 rounded-2xl bg-muted p-6">
          <h1 className="text-lg font-semibold text-foreground">Réservations momentanément fermées</h1>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {data.settings.vacationMode && data.settings.vacationMessage?.trim()
              ? data.settings.vacationMessage
              : "La réservation en ligne n'est pas disponible pour le moment."}
          </p>
          {phone && (
            <p className="mt-3 text-sm text-foreground">
              Pour toute demande : <a href={`tel:${phone.raw}`} className="font-semibold">{phone.display}</a>
            </p>
          )}
        </div>
        <BookingLinkFooter />
      </div>
    )
  }

  const cards = buildLinkServiceCards(data.services, data.vehicleTypes, data.priceMap, settings)
  const requested = service ? Number(service) : null
  const selected = requested != null ? cards.find((c) => c.id === requested) : undefined

  if (!selected) {
    return (
      <BookingLinkHome
        slug={slug}
        embed={isEmbed}
        name={name}
        logoSrc={logoSrc}
        bannerSrc={settings.bannerUrl ? bookingLinkImageSrc(slug, "banner", settings.bannerUrl) : null}
        headerText={settings.headerText}
        city={tenant.city ?? null}
        placeLabel={linkPlaceLabel(location)}
        phone={phone}
        socials={settings.showSocials ? linkSocials(tenant.socialLinks) : []}
        sections={groupLinkServices(cards, data.categories)}
      />
    )
  }

  // Prestations proposées dans le tunnel = celles affichées sur le lien (suggestions comprises).
  const visibleIds = new Set(cards.map((c) => c.id))
  const shown = data.services.filter((s) => visibleIds.has(s.id))
  // L159 : même classement Intérieur / Extérieur qu'au serveur, pour la remise phares.
  const linkServices = hasLineDiscounts(tenant.customSiteKey) ? withServiceKinds(shown, data.categories) : shown

  return (
    <>
      <BookingLinkService
        slug={slug}
        embed={isEmbed}
        name={name}
        logoSrc={logoSrc}
        service={selected}
        placeLabel={servicePlaceLabel(location)}
      />
      <BookingV2
        // L159 : même portée de remise que le serveur.
        headlightDiscount={hasLineDiscounts(tenant.customSiteKey)}
        services={linkServices}
        vehicleTypes={data.vehicleTypes}
        options={data.options}
        priceMap={data.priceMap}
        depositType={data.settings.depositType}
        depositValue={data.settings.depositValue}
        roundTrip={data.settings.roundTrip}
        freeDistanceKm={Number.parseFloat(data.settings.freeDistanceKm)}
        paymentPlan={await resolveTenantPaymentPlan(data.settings)}
        maxVehicles={data.settings.maxVehiclesPerDay}
        location={location}
        embed={isEmbed}
        tunnel={{
          slug,
          confirmationText: settings.confirmationText,
          hasCgv: hasCgv(tenant.cgv),
          legal: (
            <BookingLinkLegal
              info={{
                companyName: name,
                cgv: tenant.cgv?.trim() ?? "",
                editor: { name, address: contact.address, phone: contact.phone, email: contact.email },
              }}
            />
          ),
        }}
      />
      <BookingLinkFooter />
      {/* Dégage le pied de la barre fixe « Total + Continuer » (hors widget). */}
      {!isEmbed && <div className="h-28" aria-hidden="true" />}
    </>
  )
}
