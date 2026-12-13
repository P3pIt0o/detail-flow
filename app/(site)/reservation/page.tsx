import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { legacyReservationRedirect } from "@/lib/booking-link/tunnel"
import { getPublicationFlags } from "@/lib/company/publication"
import { isEmbedBlocked, usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { PageHeader } from "@/components/layout/page-header"
import { BookingWizard } from "@/components/booking/booking-wizard"
import { EmbedFrameSync } from "@/components/booking/embed-frame-sync"
import {
  getServices,
  getCategories,
  getVehicleTypes,
  getOptions,
  getServicePrices,
  getSettings,
} from "@/lib/booking/queries"
import { BookingV2 } from "@/components/booking-v2/booking-v2"
import { headers } from "next/headers"
import { buildCleanyzerPageMetadata } from "@/lib/seo/tenant-seo.server"
import { publicSiteHref } from "@/lib/public-site-links"
import { resolvePublicRequestTenant, resolveRequestTenant } from "@/lib/tenant"
import { isOnlineBookingOpen } from "@/lib/booking/online-booking-access"
import { BookingUnavailable } from "@/components/booking/booking-unavailable"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { db } from "@/lib/db"
import { bookingPaymentMode } from "@/lib/booking/deposit"
import { canUseFeature } from "@/lib/licensing/enforce"
import { resolvePaymentPlan, sortVehicleTypesCitadineBerlineSuv, washServices, type PaymentPlan } from "@/lib/booking/v2"
import { getLocationConfig } from "@/lib/booking/location"
import { DEFAULT_LOCATION_CONFIG, resolveLocationLabels, toPublicLocation } from "@/lib/booking/location-shared"
import { getPublicContact } from "@/lib/public-contact"
import { ClzHostShell as CleanyzerShell } from "@/components/custom-sites/cleanyzer/site-base"
import { CLZ_SITE_NAV_ITEMS } from "@/components/custom-sites/cleanyzer/nav"
import { clzBookingNeon } from "@/components/custom-sites/cleanyzer/tokens"
import { hasLineDiscounts, withServiceKinds } from "@/lib/booking/line-discounts"
import { ClzBookingBackLink } from "@/components/custom-sites/cleanyzer/booking-back-link"

/** Mêmes conditions que `createBookingAction` pour décider d'un paiement en ligne. */
async function resolveTenantPaymentPlan(settings: { depositType: string; depositValue: number }): Promise<PaymentPlan> {
  const tenant = await resolveRequestTenant()
  const [config, canPay] = tenant
    ? await Promise.all([getCompanyPaymentConfig(tenant.id), canUseFeature(tenant.id, "online_payments")])
    : [null, false]
  const onlineAllowed = canPay && Boolean(config?.paymentsEnabled) && Boolean(config?.canCollect)
  const configured = onlineAllowed ? (config?.paymentMode ?? "none") : "none"
  const mode = tenant ? await bookingPaymentMode(db, tenant.id, configured) : "none"
  return resolvePaymentPlan({
    paymentsReady: mode !== "none",
    mode,
    depositType: settings.depositType,
    depositValue: settings.depositValue,
  })
}

const legacyMetadata: Metadata = {
  title: "Réservation en ligne",
  description:
    "Réservez votre prestation de detailing en quelques clics : choix du service, du véhicule, des options, de la date et du créneau.",
}

export async function generateMetadata(): Promise<Metadata> {
  return buildCleanyzerPageMetadata({ path: "/reservation", title: "Réservation en ligne", legacy: legacyMetadata })
}

// Données de référence en direct de la base : toujours à jour.
export const dynamic = "force-dynamic"

export default async function ReservationPage({
  searchParams,
}: {
  searchParams: Promise<{ embed?: string; view?: string; [key: string]: string | string[] | undefined }>
}) {
  // Mode embarqué (widget sur site externe) : on masque le chrome du site et
  // l'en-tête de page pour n'afficher que le moteur, et on synchronise la
  // hauteur avec le site hôte. Le moteur lui-même est STRICTEMENT le même.
  const params = await searchParams
  const { embed, view } = params
  const isEmbed = embed === "1"

  const requestTenant = await resolvePublicRequestTenant()
  if (!requestTenant && (await headers()).get("x-tenant-slug")?.trim()) notFound()

  // Contrôle serveur AVANT tout chargement de BookingV2 : tenant désactivé
  // (bookingMode DISABLED, suspendu, licence sans online_booking) → aucun
  // tunnel servi. Les tunnels historiques (Spirit ACS, Rozan) sont exclus.
  if (
    requestTenant &&
    !usesLegacyBookingWizard(requestTenant.customSiteKey) &&
    !isOnlineBookingOpen(requestTenant, await canUseFeature(requestTenant.id, "online_booking"))
  ) {
    return <BookingUnavailable embed={isEmbed} />
  }

  if (
    isEmbed &&
    requestTenant &&
    isEmbedBlocked(requestTenant.customSiteKey, requestTenant.status, await getPublicationFlags(requestTenant.id))
  ) {
    notFound()
  }

  // L108 : « réservation seule » (sans site) → l'ancien lien partagé mène au tunnel /r/<slug> (307).
  const linkTarget = requestTenant
    ? legacyReservationRedirect({
        slug: requestTenant.slug,
        onboardingIntent: requestTenant.onboardingIntent,
        customSiteKey: requestTenant.customSiteKey,
        searchParams: params,
      })
    : null
  if (linkTarget) redirect(linkTarget)

  const [services, categories, vehicleTypes, options, prices, settings] = await Promise.all([
    getServices(),
    getCategories(),
    getVehicleTypes(),
    getOptions(),
    getServicePrices(),
    getSettings(),
  ])

  // Table de correspondance tarifaire pour l'aperçu client (recalcul serveur à la validation).
  const priceMap: Record<string, { priceCents: number; durationMin: number }> = {}
  for (const p of prices) {
    priceMap[`${p.serviceId}-${p.vehicleTypeId}`] = { priceCents: p.priceCents, durationMin: p.durationMin }
  }

  // Booking V2 = tunnel STANDARD (site + widget). Seuls Spirit ACS et Rozan
  // conservent le tunnel historique, choisi par customSiteKey (jamais par
  // l'état de publication du site).
  if (!usesLegacyBookingWizard(requestTenant?.customSiteKey) && !settings.vacationMode) {
    // Même configuration de lieu pour le site standard ET le widget (?embed=1).
    const tenant = await resolveRequestTenant()
    const location = {
      ...toPublicLocation(tenant ? await getLocationConfig(tenant.id) : DEFAULT_LOCATION_CONFIG),
      labels: resolveLocationLabels((tenant?.siteContent as { locationLabels?: unknown } | null)?.locationLabels),
    }
    // L55/L59 : tenant Cleanyzer (customSiteKey résolu côté serveur), hors widget.
    const neon = clzBookingNeon(requestTenant?.customSiteKey, isEmbed)
    // L159 : Intérieur / Extérieur d'après la catégorie, comme au serveur.
    const kinded = hasLineDiscounts(requestTenant?.customSiteKey) ? withServiceKinds(services, categories) : services
    const booking = (
      <>
        {neon && <ClzBookingBackLink />}
        {isEmbed && (
          <>
            <script
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('df-embed')" }}
            />
            <EmbedFrameSync />
          </>
        )}
        {view === "both" && (
          <nav aria-label="Choix du service" className={`flex flex-wrap gap-2 px-4 ${isEmbed || neon ? "pt-6" : "pt-24"}`}>
            <span aria-current="page" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
              Réserver une prestation
            </span>
            <a
              href={publicSiteHref("formules", {
                tenantKind: (await headers()).get("x-tenant-kind"),
                tenantSlug: requestTenant?.slug,
                embed: isEmbed,
                view,
              })} className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground">
              Formules d&apos;entretien
            </a>
          </nav>
        )}
        {/* Cleanyzer : l'en-tête fixe est dégagé par le lien « Retour au site » placé au-dessus. */}
        <section
          className={
            isEmbed
              ? "bg-background py-6"
              : neon
                ? "bg-background pb-16 pt-4 md:pb-20"
                : view === "both" ? "bg-background pb-16 pt-8 md:pb-20 md:pt-8" : "bg-background pb-16 pt-24 md:pb-20 md:pt-28"
          }
        >
          <BookingV2
            // L159 : thème Cleanyzer uniquement — formules d'intérieur/extérieur (aucun textile), Citadine/Berline/SUV, formule par véhicule.
            perVehicleService={neon}
            headlightDiscount={hasLineDiscounts(requestTenant?.customSiteKey)}
            services={neon ? washServices(kinded) : kinded}
            vehicleTypes={neon ? sortVehicleTypesCitadineBerlineSuv(vehicleTypes) : vehicleTypes}
            options={options}
            priceMap={priceMap}
            depositType={settings.depositType}
            depositValue={settings.depositValue}
            roundTrip={settings.roundTrip}
            freeDistanceKm={Number.parseFloat(settings.freeDistanceKm)}
            paymentPlan={await resolveTenantPaymentPlan(settings)}
            maxVehicles={settings.maxVehiclesPerDay}
            location={location}
            embed={isEmbed}
          />
        </section>
      </>
    )
    // En-tête, pied et thème néon du site. BookingV2 lui-même est inchangé.
    if (neon) {
      const contact = await getPublicContact()
      return (
        <CleanyzerShell
          navItems={CLZ_SITE_NAV_ITEMS}
          immersive
          contact={{ phone: contact.phone, phoneRaw: contact.phoneRaw, email: contact.email }}
        >
          <div className="clz-booking-neon">{booking}</div>
        </CleanyzerShell>
      )
    }
    return booking
  }

  return (
    <>
      {isEmbed ? (
        <>
          {/* Anti-flash : masque le chrome du site AVANT le premier rendu, puis
              EmbedFrameSync gère la hauteur et le nettoyage. */}
          <script
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('df-embed')" }}
          />
          <EmbedFrameSync />
        </>
      ) : (
        <PageHeader
          eyebrow="Réservation"
          title="Réservez votre rendez-vous"
          description="Composez votre prestation, choisissez un créneau et confirmez en quelques minutes."
        />
      )}
      <section className={isEmbed ? "bg-background py-6" : "border-t border-border bg-background py-12 md:py-16"}>
        <div className="mx-auto max-w-6xl px-4">
          {settings.vacationMode ? (
            <div className="mx-auto max-w-xl rounded-lg border border-border bg-card p-8 text-center">
              <h2 className="text-xl font-semibold text-balance">Réservations momentanément fermées</h2>
              <p className="mt-3 text-pretty text-muted-foreground leading-relaxed">
                {settings.vacationMessage?.trim()
                  ? settings.vacationMessage
                  : "Nous sommes actuellement en congés. La réservation en ligne rouvrira très bientôt. Merci de votre compréhension."}
              </p>
              <p className="mt-4 text-sm text-muted-foreground">
                Pour toute demande, contactez-nous via la page contact.
              </p>
            </div>
          ) : (
            <BookingWizard
              services={services}
              categories={categories}
              vehicleTypes={vehicleTypes}
              options={options}
              priceMap={priceMap}
              depositType={settings.depositType}
              depositValue={settings.depositValue}
              roundTrip={settings.roundTrip}
              freeDistanceKm={Number.parseFloat(settings.freeDistanceKm)}
            />
          )}
        </div>
      </section>
    </>
  )
}
