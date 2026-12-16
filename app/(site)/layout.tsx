import type React from "react"
import type { Metadata } from "next"
import { Navbar } from "@/components/layout/navbar"
import { Footer } from "@/components/layout/footer"
import { WhatsAppButton } from "@/components/layout/whatsapp-button"
import { SiteTracker } from "@/components/site/site-tracker"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { getCurrentTenant, isCustomDomainRequest } from "@/lib/tenant"
import { getPublicContact } from "@/lib/public-contact"
import { resolveSiteContent, type SiteContent } from "@/lib/site-content"
import { resolveCustomSite } from "@/lib/custom-sites/server"
import { getEffectivePublicPageForCurrentTenant } from "@/lib/public-page/config"
import {
  buildTenantMetadata,
  resolveTenantSeo,
  buildTenantLocalBusiness,
  resolvePublicPageRobots,
} from "@/lib/seo/tenant-seo.server"
import { serializeJsonLd } from "@/lib/seo/structured-data"
import { getSeoSettings } from "@/lib/seo/settings.server"
import { defaultHomeTitle } from "@/lib/seo/settings"
import { tenantHasPublishedBlog } from "@/lib/blog/server"
import { SPIRIT_PAGE_META, SPIRIT_TENANT_SLUG } from "@/components/custom-sites/spirit-acs/seo-content"
import { SPIRIT_LOCAL_BUSINESS_OPTIONS } from "@/components/custom-sites/spirit-acs/service-offers"
import {
  CLZ_HOME_META,
  CLZ_AREA_SERVED,
  buildClzSeo,
} from "@/components/custom-sites/cleanyzer/seo-content"
import { getPublicSitePrices } from "@/lib/custom-sites/prices.server"

/**
 * MÉTADONNÉES DE PARTAGE PAR TENANT (Open Graph / Twitter / SEO).
 *
 * Calculées CÔTÉ SERVEUR à partir du tenant de la requête (en-tête posé par le
 * middleware, jamais d'une valeur client) : chaque site public partagé
 * (Instagram, WhatsApp, Messenger…) affiche automatiquement le titre /
 * description / image de SON entreprise. Aucune donnée d'un autre tenant ne
 * peut apparaître, et cela vaut automatiquement pour tout futur tenant.
 *
 * Priorités (repli garanti — aucun champ n'est jamais vide) :
 *  - Titre       : titre du Hero personnalisé → sinon nom de l'entreprise.
 *  - Description : sous-titre Hero / texte de présentation personnalisé →
 *                  sinon texte court construit depuis le nom de l'entreprise.
 *  - Image       : logo du tenant → sinon image DetailFlow par défaut.
 *                  (Aucun champ « image Hero » n'existe en base à ce jour.)
 *
 * Hors contexte tenant (vitrine racine detailflow.fr) : renvoie {} pour
 * conserver telles quelles les métadonnées globales du root layout.
 */
export async function generateMetadata(): Promise<Metadata> {
  const seo = await resolveTenantSeo()
  // Hors contexte tenant (vitrine racine detailflow.fr) : conserver les
  // métadonnées globales du root layout.
  if (!seo.tenant) return {}
  const tenant = seo.tenant

  const clean = (v: string | null | undefined) => {
    const t = (v ?? "").trim()
    return t ? t : null
  }

  const city = clean(tenant.city)
  const name = seo.siteName

  // Titre : le titre éditable du tenant reste PRIORITAIRE. À défaut, pour Spirit
  // ACS on utilise le titre éditorial local dédié ; sinon un repli générique
  // localisé. (`heroHighlight` n'est qu'un fragment mis en avant DANS le titre :
  // jamais concaténé.)
  const genericTitle = city ? `Detailing automobile à ${city} | ${name}` : name
  // CLEANYZER : titre/description SEO éditoriaux PRIORITAIRES (mots-clés locaux
  // validés), comme la description Spirit — le hero DB n'est pas affiché par
  // ce site personnalisé et ne doit donc pas piloter son référencement.
  const isCleanyzer = seo.customSiteKey === "cleanyzer"
  // L78 (D5) : réglages « Référencement ». Titre et description saisis → sites STANDARD seulement ;
  // sans saisie, titre standard = « Detailing à {ville} — {entreprise} ». Code Search Console : tous.
  const seoSettings = await getSeoSettings(tenant.id)
  const isStandardSite = !seo.customSiteKey && !seo.isSpirit
  const title = isStandardSite
    ? (clean(seoSettings.homeTitle) ?? defaultHomeTitle(name, city))
    : isCleanyzer
      ? CLZ_HOME_META.title
      : (clean(tenant.heroTitle) ?? (seo.isSpirit ? SPIRIT_PAGE_META.home.title : genericTitle))

  // Description :
  //  - Spirit ACS → description SEO éditoriale PRIORITAIRE. Aucune valeur Neon
  //    (heroSubtitle / about.text) ne doit la remplacer (exigence SEO).
  //  - Autres tenants → sous-titre / présentation personnalisés d'abord, puis
  //    repli générique construit depuis le nom (aucune prestation inventée).
  const rawContent = (tenant.siteContent ?? null) as SiteContent | null
  const genericDesc = `${name} — detailing et entretien automobile${
    city ? ` à ${city}` : ""
  }. Demandez votre devis personnalisé en ligne.`
  const description = isCleanyzer
    ? CLZ_HOME_META.description
    : seo.isSpirit
    ? SPIRIT_PAGE_META.home.description
    : ((isStandardSite ? clean(seoSettings.homeDescription) : null) ??
      clean(tenant.heroSubtitle) ??
      clean(rawContent?.about?.text) ??
      genericDesc)

  // Directive d'indexation : une page publique standard n'est indexable que si
  // elle est PUBLIÉE et que l'indexation a été autorisée dans le configurateur.
  // Les sites personnalisés et les sites `website` restent indexés comme avant
  // (résolu dans `resolvePublicPageRobots`). S'applique aussi aux sous-pages du
  // segment (ex. `/reservation`) par héritage des métadonnées du layout.
  const robots = await resolvePublicPageRobots()

  // Métadonnées centralisées : canonique tenant-aware (conserve ?tenant=),
  // Open Graph + Twitter, image OG et favicon Spirit le cas échéant.
  const metadata = await buildTenantMetadata({ path: "/", title, description, robots })
  // L67 : sous-pages Cleanyzer « X | Cleanyzer » (le gabarit racine ajoute « | DetailFlow »).
  if (isCleanyzer) metadata.title = { default: title, template: `%s | ${name}` }
  return seoSettings.googleSiteVerification
    ? { ...metadata, verification: { google: seoSettings.googleSiteVerification } }
    : metadata
}

// Données structurées Schema.org (LocalBusiness/AutoWash) pour un SEO local
// optimal. Le JSON-LD est construit côté serveur via `buildTenantLocalBusiness`
// à partir des coordonnées RÉELLES du tenant (adresse structurée, horaires,
// réseaux) : aucune donnée statique, aucune propriété vide.
function StructuredData({ jsonLd }: { jsonLd: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
    />
  )
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  // Branding par tenant : nom + logo de l'entreprise du site courant.
  // Sur le domaine racine (vitrine DetailFlow), aucun tenant → repli siteConfig.
  const tenant = await getCurrentTenant()
  // L92 : domaine personnalisé inconnu, en attente ou détaché → 404, aucune donnée.
  if (!tenant && isCustomDomainRequest(await headers())) notFound()
  const brandName = tenant?.name
  const logoSrc = tenant?.logoUrl ? `/api/company-logo?company=${encodeURIComponent(tenant.slug)}` : undefined

  // Coordonnées publiques réelles du tenant (jamais de données statiques).
  const contact = await getPublicContact()
  // L78 : lien « Blog » seulement si le tenant a le droit ET au moins un article publié.
  const showBlog = await tenantHasPublishedBlog()

  // DISPATCH DE SHELL : un site personnalisé enregistré avec `ownShell` fournit
  // sa PROPRE navigation/pied de page. Résolu ici (avant le calcul des couleurs)
  // pour garantir que le configurateur LOT 2 n'affecte JAMAIS un site custom.
  const customSite = await resolveCustomSite()
  const useOwnShell = Boolean(customSite?.ownShell)

  // Config LOT 2 : couleurs d'accent éditables dans le configurateur. Elles ne
  // s'appliquent qu'au SHELL STANDARD (jamais aux sites personnalisés Spirit
  // ACS / Rozan / Cleanyzer, exclus ci-dessus). Repli garanti sur les couleurs
  // de marque de l'entreprise puis sur le thème par défaut : un tenant sans
  // config obtient exactement le comportement historique.
  const publicPage = customSite ? null : await getEffectivePublicPageForCurrentTenant()
  const accentPrimary = publicPage?.accentPrimary ?? tenant?.brandPrimary ?? null
  const accentSecondary = publicPage?.accentSecondary ?? tenant?.brandSecondary ?? null

  // Couleurs de marque du tenant : surcharge des variables de thème UNIQUEMENT
  // si l'entreprise en a défini. Sinon aucune variable n'est injectée → la
  // vitrine racine (detailflow.fr) et les tenants sans couleur gardent le thème
  // par défaut de globals.css. Les hex sont des valeurs CSS valides pour ces vars.
  const brandStyle: React.CSSProperties = {}
  if (accentPrimary) {
    ;(brandStyle as Record<string, string>)["--primary"] = accentPrimary
    ;(brandStyle as Record<string, string>)["--ring"] = accentPrimary
  }
  if (accentSecondary) {
    ;(brandStyle as Record<string, string>)["--secondary"] = accentSecondary
  }
  const hasBrandColors = Boolean(accentPrimary || accentSecondary)

  // Contenu personnalisable du pied de page (texte + slogan). Repli sur le
  // comportement par défaut du composant Footer si le tenant n'a rien renseigné.
  const footerContent = resolveSiteContent(tenant?.siteContent).footer

  // JSON-LD LocalBusiness/AutoWash construit à partir des données RÉELLES du
  // tenant (adresse postale structurée complète, horaires, réseaux, fiche
  // Google vérifiée). `hasMap` et `sameAs` sont dérivés en interne des sources
  // Google/réseaux existantes. Renvoie null hors contexte tenant → aucun script.
  // CLEANYZER : zone servie et fourchette de prix issues du barème de Tom.
  // SPIRIT ACS (L85) : les 14 communes confirmées (objets `City`) + `@id` stable.
  const isCleanyzer = tenant?.customSiteKey?.trim() === "cleanyzer"
  const isSpirit = tenant?.customSiteKey?.trim() === "spirit-acs" || tenant?.slug === SPIRIT_TENANT_SLUG
  const localBusinessJsonLd = tenant
    ? await buildTenantLocalBusiness(
        isCleanyzer
          ? {
              areaServed: CLZ_AREA_SERVED,
              priceRange: buildClzSeo(await getPublicSitePrices("cleanyzer")).priceRange || undefined,
              withStableId: true,
            }
          : isSpirit
            ? SPIRIT_LOCAL_BUSINESS_OPTIONS
            : undefined,
      )
    : null

  if (useOwnShell) {
    return (
      <div style={hasBrandColors ? brandStyle : undefined}>
        {tenant && <SiteTracker tenant={tenant.slug} />}
        {localBusinessJsonLd && <StructuredData jsonLd={localBusinessJsonLd} />}
        {/* Le bouton WhatsApp des sites à shell propre est monté PAR leur shell
            (ex. SpiritSiteShell), afin de porter un message pré-rempli adapté à
            l'univers du site. Il n'est donc pas rendu ici pour éviter un doublon. */}
        <main id="contenu">{children}</main>
      </div>
    )
  }

  return (
    <div style={hasBrandColors ? brandStyle : undefined}>
      {/* Tracking analytics des pages publiques tenant uniquement (jamais admin,
          jamais la vitrine racine sans tenant). companyId résolu côté serveur. */}
      {tenant && <SiteTracker tenant={tenant.slug} />}
      {localBusinessJsonLd && <StructuredData jsonLd={localBusinessJsonLd} />}
      {/* `data-df-chrome` : chrome du site standard, masqué en mode embarqué
          (widget de réservation `?embed=1`). `contents` = le wrapper ne crée
          aucune boîte, la mise en page (sticky/fixed) des enfants est préservée. */}
      <a
        href="#contenu"
        data-df-chrome
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Aller au contenu
      </a>
      <div data-df-chrome className="contents">
        <Navbar brandName={brandName} logoSrc={logoSrc} phone={contact.phone} phoneRaw={contact.phoneRaw} showBlog={showBlog} />
      </div>
      <main id="contenu">{children}</main>
      <div data-df-chrome className="contents">
        <Footer
          brandName={brandName}
          logoSrc={logoSrc}
          tenantSlug={tenant?.slug ?? null}
          contact={contact}
          socialLinks={(tenant?.socialLinks as Record<string, string> | null) ?? null}
          footerText={footerContent.text || undefined}
          footerTagline={
            footerContent.tagline ||
            (tenant?.customSiteKey?.trim() === "cleanyzer" ? "Nettoyage et detailing automobile" : undefined)
          }
          showPoweredBy={tenant?.customSiteKey?.trim() === "cleanyzer"}
          showBlog={showBlog}
        />
      </div>
      <div data-df-chrome data-df-whatsapp className="contents">
        <WhatsAppButton phone={contact.phoneRaw} />
      </div>
    </div>
  )
}
