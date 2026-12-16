import type { Metadata } from "next"
import { Info } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { getCustomSiteAdminProfile } from "@/lib/admin/custom-site-admin-profile"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { buildEmbedScriptSnippet } from "@/lib/embed/snippet"
import { usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { getCategories, getServicePrices, getServices, getSettings, getVehicleTypes } from "@/lib/booking/queries"
import { getLocationConfig } from "@/lib/booking/location"
import { toPublicLocation } from "@/lib/booking/location-shared"
import { hasCgv, readBookingLinkSettings } from "@/lib/booking-link/settings"
import { linkPlaceChips, linkPlaceLabel, linkSocials } from "@/lib/booking-link/view"
import { formatPhoneDisplay } from "@/lib/booking-link/includes"
import type { PriceMap } from "@/components/booking/shared"
import { BookingLinkEditor } from "@/components/admin/booking-link/booking-link-editor"

export const metadata: Metadata = { title: "Mon lien de réservation" }

export const dynamic = "force-dynamic"

const HEX_RE = /^#[0-9a-fA-F]{6}$/

/**
 * L108 — « MON LIEN DE RÉSERVATION » : personnalisation du tunnel `/r/<slug>`
 * (distinct de « Mon site »), aperçu en direct, partage.
 *
 * ISOLATION : le tenant vient UNIQUEMENT de `requireCompanyMember()` ; toutes
 * les lectures passent son `id` explicitement. L'URL et le code du widget sont
 * calculés CÔTÉ SERVEUR. Aucune restriction de forfait.
 */
export default async function MonLienPage() {
  const ctx = await requireCompanyMember()
  const { tenant } = ctx

  if (usesLegacyBookingWizard(tenant.customSiteKey)) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Mon lien de réservation</h1>
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-muted/40 p-4">
          <Info className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-base text-muted-foreground text-pretty">
            Votre site utilise un parcours de réservation dédié : le lien de réservation renvoie vers celui-ci et ne se
            personnalise pas depuis cet écran.
          </p>
        </div>
      </div>
    )
  }

  const companyId = tenant.id
  const [services, categories, vehicleTypes, prices, businessSettings, locationConfig] = await Promise.all([
    getServices(companyId),
    getCategories(companyId),
    getVehicleTypes(companyId),
    getServicePrices(companyId),
    getSettings(companyId),
    getLocationConfig(companyId),
  ])

  const priceMap: PriceMap = {}
  for (const p of prices) {
    priceMap[`${p.serviceId}-${p.vehicleTypeId}`] = { priceCents: p.priceCents, durationMin: p.durationMin }
  }

  const clean = (v: string | null | undefined) => (v ?? "").trim() || null
  const phone = clean(businessSettings.businessPhone) ?? clean(tenant.phone)
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const reachable = tenant.status !== "SUSPENDED" && tenant.status !== "ARCHIVED"
  const { hideShareActions } = getCustomSiteAdminProfile(tenant.customSiteKey)
  const brand = clean(tenant.brandPrimary)

  return (
    <BookingLinkEditor
      slug={tenant.slug}
      companyId={companyId}
      initialSettings={readBookingLinkSettings(tenant.siteContent, companyId)}
      company={{
        name: clean(businessSettings.businessName) ?? tenant.name,
        logoSrc: tenant.logoUrl ? `/api/company-logo?company=${encodeURIComponent(tenant.slug)}` : null,
        city: clean(tenant.city),
        placeLabel: linkPlaceLabel(toPublicLocation(locationConfig)),
        placeChips: linkPlaceChips(toPublicLocation(locationConfig)),
        phone: phone ? { display: formatPhoneDisplay(phone.replace(/[^\d+]/g, ""), phone), raw: phone.replace(/[^\d+]/g, "") } : null,
        socials: linkSocials(tenant.socialLinks),
        color: brand && HEX_RE.test(brand) ? brand : null,
      }}
      services={services.map((s) => ({
        id: s.id,
        categoryId: s.categoryId,
        name: s.name,
        slug: s.slug,
        description: s.description,
        image: s.image,
        basePriceCents: s.basePriceCents,
        durationMin: s.durationMin,
        highlightKind: s.highlightKind,
        highlightLabel: s.highlightLabel,
      }))}
      categories={categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description }))}
      vehicleTypes={vehicleTypes.map((v) => ({
        id: v.id,
        name: v.name,
        slug: v.slug,
        description: v.description,
        examples: v.examples,
      }))}
      priceMap={priceMap}
      cgvMissing={!hasCgv(tenant.cgv)}
      share={
        hideShareActions
          ? null
          : {
              url: humanReservationUrl(tenant.slug, rootDomain),
              scriptSnippet: buildEmbedScriptSnippet(tenant.slug, rootDomain),
              reachable,
            }
      }
    />
  )
}
