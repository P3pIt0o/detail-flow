import "server-only"

/**
 * L78 — Lecture / écriture des réglages « Référencement » (table `tenantSeoSettings`).
 * Filtrage systématique par `companyId` (tenant résolu côté serveur, jamais par le client).
 * Lecture tolérante : table absente ou erreur → réglages vides, le site reste servi (D4).
 */
import { cache } from "react"
import { and, asc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { businessHours, services, tenantSeoSettings } from "@/lib/db/schema"
import type { Tenant } from "@/lib/tenant"
import { getTenantGoogleRating } from "@/lib/reviews/public"
import { getPublicPageConfigRow } from "@/lib/public-page/config"
import { tenantOfficialOrigin } from "@/lib/tenant-shared"
import { buildLocalBusinessJsonLd, serializeJsonLd } from "./structured-data"
import { EMPTY_SEO_SETTINGS, type SeoSettings } from "./settings"

export const getSeoSettings = cache(async (companyId: number): Promise<SeoSettings> => {
  try {
    const [row] = await db
      .select({
        homeTitle: tenantSeoSettings.homeTitle,
        homeDescription: tenantSeoSettings.homeDescription,
        googleSiteVerification: tenantSeoSettings.googleSiteVerification,
        googleBusinessUrl: tenantSeoSettings.googleBusinessUrl,
      })
      .from(tenantSeoSettings)
      .where(eq(tenantSeoSettings.companyId, companyId))
      .limit(1)
    return row ?? EMPTY_SEO_SETTINGS
  } catch {
    return EMPTY_SEO_SETTINGS
  }
})

/**
 * Bloc « Vous avez déjà votre site ? » : code à copier contenant la fiche entreprise lisible par Google
 * (JSON-LD LocalBusiness) construite depuis les données RÉELLES de CE tenant : nom, adresse, téléphone,
 * horaires, zone, prestations visibles, note des avis Google. Toutes les lectures filtrent par `companyId`.
 */
export async function buildOwnSiteJsonLdSnippet(tenant: Tenant): Promise<string> {
  const [hours, serviceRows, rating, settings, page] = await Promise.all([
    db
      .select({ day: businessHours.dayOfWeek, open: businessHours.isOpen, from: businessHours.openTime, to: businessHours.closeTime })
      .from(businessHours)
      .where(eq(businessHours.companyId, tenant.id))
      .catch(() => []),
    db
      .select({ name: services.name })
      .from(services)
      .where(and(eq(services.companyId, tenant.id), eq(services.visible, true)))
      .orderBy(asc(services.sortOrder))
      .catch(() => []),
    getTenantGoogleRating(tenant.id).catch(() => null),
    getSeoSettings(tenant.id),
    getPublicPageConfigRow(tenant.id).catch(() => null),
  ])
  const zone = page?.interventionZone?.trim()
  const officialOrigin = tenantOfficialOrigin(tenant.slug)
  const jsonLd = buildLocalBusinessJsonLd({
    name: tenant.name,
    url: officialOrigin ? `${officialOrigin}/` : null,
    telephone: tenant.phone,
    email: tenant.email,
    address: {
      streetAddress: tenant.address,
      postalCode: tenant.postalCode,
      addressLocality: tenant.city,
      addressCountry: tenant.country,
    },
    openingHours: hours,
    areaServed: zone ? [zone] : tenant.city ? [tenant.city] : null,
    sameAs: [...(rating?.url ? [rating.url] : []), ...(settings.googleBusinessUrl ? [settings.googleBusinessUrl] : [])],
    hasMap: rating?.url ?? null,
    services: serviceRows.map((s) => s.name),
    aggregateRating: rating && rating.reviewCount ? { ratingValue: rating.rating, reviewCount: rating.reviewCount } : null,
  })
  return `<script type="application/ld+json">${serializeJsonLd(jsonLd)}</script>`
}

export async function saveSeoSettings(companyId: number, value: SeoSettings): Promise<void> {
  await db
    .insert(tenantSeoSettings)
    .values({ companyId, ...value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: tenantSeoSettings.companyId, set: { ...value, updatedAt: new Date() } })
}
