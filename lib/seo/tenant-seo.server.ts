import "server-only"

/**
 * PONT SERVEUR entre le tenant courant et les helpers SEO purs.
 *
 * Centralise, pour les pages publiques, la résolution de :
 *   - l'identité SEO du tenant (slug + futur domaine vérifié) ;
 *   - les métadonnées de page (tenant-aware, via `buildTenantPageMetadata`) ;
 *   - les données de l'établissement pour le JSON-LD `LocalBusiness/AutoWash`.
 *
 * Aucune donnée inventée : tout provient du tenant réel (`getCurrentTenant`,
 * table `companies`) ou, pour Spirit ACS uniquement, de sa configuration
 * éditoriale isolée (`seo-content.ts`).
 *
 * ISOLATION : le tenant est toujours résolu côté serveur (en-tête middleware),
 * jamais depuis une valeur du navigateur.
 */

import type { Metadata } from "next"
import { cache } from "react"
import { siteConfig } from "@/config/site"
import { getCurrentTenant, type Tenant } from "@/lib/tenant"
import { getPublicHours } from "@/lib/public-contact"
import { getTenantGoogleRating } from "@/lib/reviews/public"
import {
  tenantSeoIdentity,
  tenantCanonicalUrl,
  resolveTenantOrigin,
  type TenantSeoIdentity,
} from "./tenant-url"
import { tenantCanonicalHost, tenantCanonicalPathPrefix, tenantOfficialHost } from "@/lib/tenant-shared"
import { customDomainsEnabled } from "@/lib/custom-domains/shared"
import { getSeoSettings } from "./settings.server"
import { buildTenantPageMetadata } from "./tenant-metadata"
import { buildLocalBusinessJsonLd, LOCAL_BUSINESS_ID_FRAGMENT, type LocalBusinessInput } from "./structured-data"
import { resolvePublicRobots } from "./robots"
import { hasFeature } from "@/lib/licensing/server"
import { getEffectivePublicPageForCurrentTenant } from "@/lib/public-page/config"
import { SPIRIT_TENANT_SLUG, SPIRIT_BUSINESS, SPIRIT_OPENING_HOURS, SPIRIT_SOCIALS } from "@/components/custom-sites/spirit-acs/seo-content"

/** Chemin de l'image Open Graph propre à Spirit ACS (existe dans /public). */
const SPIRIT_OG_IMAGE = "/custom-sites/spirit-acs/og-spirit-acs.png"
/** Icône (favicon) propre à Spirit ACS. */
const SPIRIT_ICON = "/custom-sites/spirit-acs/icon.png"

/**
 * Visuels de partage PROPRES à un site personnalisé (image OG 1200×630 +
 * favicon), indexés par `customSiteKey`. Fichiers réels présents dans /public.
 * Un site absent de cette table garde l'image OG générique DetailFlow.
 */
const CUSTOM_SITE_SHARE_ASSETS: Record<string, { ogImage: string; ogAlt: string; icon: string }> = {
  "spirit-acs": { ogImage: SPIRIT_OG_IMAGE, ogAlt: "Spirit ACS — detailing automobile", icon: SPIRIT_ICON },
  cleanyzer: {
    ogImage: "/custom-sites/cleanyzer/og-cleanyzer.jpg",
    ogAlt: "CLEANYZER — nettoyage de voiture à domicile à Annecy",
    icon: "/custom-sites/cleanyzer/icon.png",
  },
}

/** Base absolue DetailFlow sans slash final. */
const BASE = siteConfig.seo.url.replace(/\/+$/, "")

export type ResolvedTenantSeo = {
  /** Tenant courant, ou null hors contexte tenant. */
  tenant: Tenant | null
  /** Identité SEO (slug + domaine vérifié futur) — null hors tenant. */
  identity: TenantSeoIdentity | null
  /** Vrai si le tenant courant est Spirit ACS (contenu éditorial dédié). */
  isSpirit: boolean
  /** Clé de site personnalisé du tenant (« cleanyzer »…), ou null. */
  customSiteKey: string | null
  /** Nom d'affichage du tenant (ou nom DetailFlow par défaut). */
  siteName: string
}

/**
 * Résout l'identité SEO du tenant courant. Mémoïsé par requête.
 * Prépare le futur domaine personnalisé : `publicDomain` reste `null` tant
 * qu'aucun champ vérifié n'existe (aucune migration dans cette tâche).
 */
export const resolveTenantSeo = cache(async (): Promise<ResolvedTenantSeo> => {
  const tenant = await getCurrentTenant()
  if (!tenant) {
    return { tenant: null, identity: null, isSpirit: false, customSiteKey: null, siteName: siteConfig.brand.name }
  }
  const identity = tenantSeoIdentity({
    slug: tenant.slug,
    // Domaine personnalisé VÉRIFIÉ (table fermée `TENANT_CANONICAL_HOST`) :
    // Spirit ACS bascule sur `www.spiritacs.com`. Tout autre tenant reste `null`
    // → forme historique `?tenant=` (aucun changement pour les autres tenants).
    // L92 : domaine personnalisé ACTIF de la table (interrupteur allumé) ;
    // L78 : sinon sous-domaine officiel `{slug}.{racine}` si TENANT_SUBDOMAIN_URLS est actif.
    publicDomain: tenantCanonicalHost(tenant.slug) ?? (await activeCustomDomain(tenant.id)) ?? tenantOfficialHost(tenant.slug),
    // Site servi sous `/p/<slug>` (table fermée `TENANT_PATH_CANONICAL`, ex.
    // Cleanyzer) : canonique sur ce chemin plutôt que `?tenant=`.
    publicPathPrefix: tenantCanonicalPathPrefix(tenant.slug),
  })
  const customSiteKey = tenant.customSiteKey?.trim() || null
  return {
    tenant,
    identity,
    isSpirit: customSiteKey === "spirit-acs" || tenant.slug === SPIRIT_TENANT_SLUG,
    customSiteKey,
    siteName: tenant.name || siteConfig.brand.name,
  }
})

/** L92 : domaine personnalisé actif du tenant, ou null (interrupteur coupé : aucune requête). */
async function activeCustomDomain(companyId: number): Promise<string | null> {
  if (!customDomainsEnabled()) return null
  try {
    const { getActiveDomainForCompany } = await import("@/lib/custom-domains/store")
    return await getActiveDomainForCompany(companyId, new Date())
  } catch {
    return null
  }
}

/**
 * Directive robots de la page publique du TENANT COURANT, ou `undefined`
 * (aucune directive → indexable, comportement historique).
 *
 * Compose la politique PURE `resolvePublicRobots` avec l'état réel du tenant :
 *  - site personnalisé (customSiteKey) ou feature `website` → jamais dégradé
 *    (indexé comme avant) ;
 *  - page publique standard self-service → indexée uniquement si PUBLIÉE et si
 *    l'indexation a été explicitement autorisée dans le configurateur ; sinon
 *    `noindex` (brouillon → `nofollow` également).
 *
 * Toutes les lectures sont scopées au tenant courant (résolu côté serveur) et
 * tolérantes à l'absence de config (repli non-publié). Mémoïsé par requête via
 * les helpers sous-jacents.
 */
/**
 * Sites en prépublication : indexation temporairement désactivée, liens suivis.
 * Vide depuis la mise en ligne de Cleanyzer sur www.cleanyzer.fr (L50).
 */
const PREPUBLICATION_NOINDEX_SITE_KEYS = new Set<string>()
const PREPUBLICATION_ROBOTS: Metadata["robots"] = { index: false, follow: true }

function isPrepublicationSite(customSiteKey: string | null | undefined): boolean {
  const key = customSiteKey?.trim()
  return Boolean(key && PREPUBLICATION_NOINDEX_SITE_KEYS.has(key))
}

export async function resolvePublicPageRobots(): Promise<Metadata["robots"] | undefined> {
  const seo = await resolveTenantSeo()
  if (!seo.tenant) return undefined
  const tenant = seo.tenant

  if (isPrepublicationSite(tenant.customSiteKey)) return PREPUBLICATION_ROBOTS

  const isCustomSite = Boolean(tenant.customSiteKey?.trim())

  // Feature `website` : offres payantes / LIFETIME / sites custom. Un échec de
  // lecture licence ne doit jamais dégrader l'indexation d'un site existant →
  // on considère alors « historique » (aucune directive).
  let hasWebsiteFeature = false
  try {
    hasWebsiteFeature = await hasFeature(tenant.id, "website")
  } catch {
    hasWebsiteFeature = true
  }

  let isPublished = false
  let seoIndexable = false
  // La config n'est consultée que pour un site standard self-service (les autres
  // cas sont déjà tranchés « indexable » par la règle pure).
  if (!isCustomSite && !hasWebsiteFeature) {
    const pp = await getEffectivePublicPageForCurrentTenant()
    isPublished = pp?.isPublished ?? false
    seoIndexable = pp?.seoIndexable ?? false
  }

  const directive = resolvePublicRobots({
    hasTenant: true,
    isCustomSite,
    hasWebsiteFeature,
    isPublished,
    seoIndexable,
  })
  return directive ?? undefined
}

/** URL canonique tenant-aware d'un chemin pour le tenant courant. */
export async function tenantCanonical(path: string): Promise<string> {
  const { identity } = await resolveTenantSeo()
  if (!identity) {
    return path === "/" ? `${BASE}/` : `${BASE}${path.replace(/[?#].*$/, "")}`
  }
  return tenantCanonicalUrl(path, identity)
}

/**
 * Construit les métadonnées d'une page publique pour le tenant courant.
 * Utilise l'image OG + favicon Spirit lorsque le tenant est Spirit ACS ;
 * sinon retombe sur l'image OG générique DetailFlow.
 */
export async function buildTenantMetadata(args: {
  path: string
  title: string
  description: string
  robots?: Metadata["robots"]
}): Promise<Metadata> {
  const seo = await resolveTenantSeo()

  // Hors contexte tenant : métadonnées DetailFlow génériques.
  if (!seo.identity) {
    const canonical = args.path === "/" ? `${BASE}/` : `${BASE}${args.path}`
    return {
      title: { absolute: args.title },
      description: args.description,
      alternates: { canonical },
      ...(args.robots ? { robots: args.robots } : {}),
    }
  }

  const share = resolveShareAssets(seo)
  // Image OG en URL absolue : sur le domaine personnalisé du tenant lorsqu'il
  // existe (cohérence avec la canonique), sinon sur la base DetailFlow.
  const originBase = resolveTenantOrigin(seo.identity) ?? BASE
  const imageUrl = `${originBase}${share ? share.ogImage : siteConfig.seo.ogImage}`

  return buildTenantPageMetadata({
    identity: seo.identity,
    path: args.path,
    title: args.title,
    description: args.description,
    siteName: seo.siteName,
    imageUrl,
    imageAlt: share ? share.ogAlt : seo.siteName,
    icons: share ? { icon: share.icon, apple: share.icon } : undefined,
    neutralizePlatformTags: Boolean(seo.isSpirit || seo.customSiteKey === "cleanyzer"),
    robots: isPrepublicationSite(seo.customSiteKey) ? PREPUBLICATION_ROBOTS : args.robots,
  })
}

/**
 * L67 : métadonnées d'une sous-page. Sur l'hôte Cleanyzer uniquement, titre/description/partage
 * portent le nom du tenant (jamais « DetailFlow ») ; pour tout le reste, `legacy` est renvoyé tel quel.
 */
export async function buildCleanyzerPageMetadata(args: {
  path: string
  title: string
  legacy: Metadata
  robots?: Metadata["robots"]
}): Promise<Metadata> {
  const seo = await resolveTenantSeo()
  if (seo.customSiteKey !== "cleanyzer") return args.legacy
  return buildTenantMetadata({
    path: args.path,
    title: `${args.title} | ${seo.siteName}`,
    description: `${seo.siteName} — ${args.title}`,
    robots: args.robots,
  })
}

/** Visuels de partage du site personnalisé courant (Spirit inclus), ou null. */
function resolveShareAssets(seo: ResolvedTenantSeo) {
  if (seo.isSpirit) return CUSTOM_SITE_SHARE_ASSETS["spirit-acs"]
  return seo.customSiteKey ? (CUSTOM_SITE_SHARE_ASSETS[seo.customSiteKey] ?? null) : null
}

/** Extrait les liens de réseaux sociaux réels depuis le champ jsonb du tenant. */
function extractSameAs(tenant: Tenant): string[] {
  const raw = tenant.socialLinks
  if (!raw || typeof raw !== "object") return []
  const out: string[] = []
  for (const value of Object.values(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim().startsWith("http")) out.push(value.trim())
  }
  return out
}

/**
 * Construit le JSON-LD `AutoWash` du tenant courant à partir de ses données
 * RÉELLES (coordonnées, horaires, adresse structurée, réseaux). Renvoie `null`
 * hors contexte tenant. Aucune propriété vide n'est émise (voir structured-data).
 */
export async function buildTenantLocalBusiness(args?: {
  /** Villes réellement confirmées (areaServed). */
  areaServed?: string[] | null
  /** Émet `areaServed` en objets `City` (opt-in, défaut : chaînes — Cleanyzer inchangé). */
  areaServedAsCity?: boolean
  /** Fourchette de prix publiée (ex. « 30 € – 160 € »), si connue. */
  priceRange?: string | null
  /** Émet un `@id` stable `<accueil canonique>#business` (opt-in, défaut : non). */
  withStableId?: boolean
}): Promise<Record<string, unknown> | null> {
  const seo = await resolveTenantSeo()
  if (!seo.identity || !seo.tenant) return null
  const tenant = seo.tenant

  const hours = seo.isSpirit ? SPIRIT_OPENING_HOURS : await getPublicHours()

  // Fiche Google VÉRIFIÉE du tenant (lien réel `googleMapsUri`), réutilisée
  // depuis l'intégration Google existante. `null` si aucun établissement Google
  // n'est configuré → `hasMap` est alors omis (jamais de recherche générique).
  // Isolation : `tenant.id` est le companyId résolu côté serveur.
  let googleUrl: string | null = null
  try {
    const rating = await getTenantGoogleRating(tenant.id)
    googleUrl = rating?.url ?? null
  } catch {
    googleUrl = null
  }

  // sameAs = réseaux réels du tenant + fiche Google vérifiée (déduplication et
  // validation HTTP(S) assurées par le constructeur pur `sanitizeSameAs`).
  // L78 : lien de la fiche Google saisi dans « Référencement » (validé https + domaine Google).
  const seoSettings = await getSeoSettings(tenant.id)
  const sameAs = [
    ...extractSameAs(tenant),
    ...(seo.isSpirit && SPIRIT_SOCIALS.facebook ? [SPIRIT_SOCIALS.facebook] : []),
    ...(googleUrl ? [googleUrl] : []),
    ...(seoSettings.googleBusinessUrl ? [seoSettings.googleBusinessUrl] : []),
  ]

  const logoAbsolute = tenant.logoUrl
    ? `${BASE}/api/company-logo?company=${encodeURIComponent(tenant.slug)}`
    : seo.isSpirit && resolveTenantOrigin(seo.identity)
      ? `${resolveTenantOrigin(seo.identity)}${SPIRIT_ICON}`
      : null

  // Repli SEO Spirit ACS : coordonnées professionnelles vérifiées utilisées
  // UNIQUEMENT quand la donnée Neon correspondante est absente (la donnée réelle
  // du tenant reste toujours prioritaire). `null` pour les autres tenants.
  const biz = seo.isSpirit ? SPIRIT_BUSINESS : null
  const share = resolveShareAssets(seo)

  const homeUrl = await tenantCanonical("/")
  const input: LocalBusinessInput = {
    id: args?.withStableId ? `${homeUrl}${LOCAL_BUSINESS_ID_FRAGMENT}` : null,
    type: "AutoWash",
    // Spirit (fiche L85) : nom affiché « Spirit ACS » ; la raison commerciale et
    // la graphie du domaine passent en noms alternatifs.
    name: biz?.alternateName ?? seo.siteName,
    alternateName: biz ? [biz.name, "spiritacs"] : null,
    url: homeUrl,
    telephone: tenant.phone ?? biz?.phone ?? null,
    email: tenant.email ?? null,
    logo: logoAbsolute,
    image: share ? `${resolveTenantOrigin(seo.identity) ?? BASE}${share.ogImage}` : logoAbsolute,
    // Adresse postale structurée : donnée Neon réelle d'abord, repli Spirit
    // vérifié ensuite. Les champs absents ne produisent aucune propriété.
    address: {
      streetAddress: tenant.address ?? biz?.streetAddress ?? null,
      postalCode: tenant.postalCode ?? biz?.postalCode ?? null,
      addressLocality: tenant.city ?? biz?.addressLocality ?? null,
      addressRegion: biz?.addressRegion ?? null,
      addressCountry: tenant.country ?? biz?.addressCountry ?? null,
    },
    openingHours: hours.map((h) => ({ day: h.day, open: h.open, from: h.from ?? null, to: h.to ?? null })),
    areaServed: args?.areaServed ?? null,
    areaServedAsCity: args?.areaServedAsCity ?? false,
    sameAs: sameAs.length ? sameAs : null,
    // Uniquement la fiche Google vérifiée du tenant courant, jamais une
    // recherche générique sur la ville.
    hasMap: googleUrl,
    priceRange: args?.priceRange ?? null,
  }

  return buildLocalBusinessJsonLd(input)
}
