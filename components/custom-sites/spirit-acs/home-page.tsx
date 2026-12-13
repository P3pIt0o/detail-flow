/**
 * Page d'accueil du site personnalisé Spirit ACS (composant SERVEUR).
 *
 * Consomme UNIQUEMENT le contrat public `CustomSitePublicData` (lot 1) : le
 * tenant est déjà résolu côté serveur, les données lourdes sont chargées via
 * les loaders paresseux, et AUCUNE logique métier n'est dupliquée (pas de `db`,
 * pas de Drizzle, pas de `companyId` client, pas de calcul de prix/dispo, pas
 * de création de réservation, pas de Stripe).
 *
 * Chaque section se masque proprement si sa donnée est absente. Les libellés de
 * navigation ne s'affichent que lorsque la section correspondante existe.
 */

import type { CustomSitePublicData } from "@/lib/custom-sites/types"
import type { CustomRequestsConfig } from "@/lib/custom-requests"
import { activeTypes, resolveCustomRequestTexts } from "@/lib/custom-requests"
import { SITE_CONTENT_DEFAULTS } from "@/lib/site-content"
import { SpiritSiteShell } from "./site-shell"
import { SpiritHero } from "./spirit-hero"
import { SpiritPrestations } from "./spirit-prestations"
import { SpiritRealisations } from "./spirit-realisations"
import { SpiritGaleriePhotos } from "./spirit-galerie-photos"
import { SpiritQuiSommesNous } from "./spirit-qui-sommes-nous"
import { SpiritProcess } from "./spirit-process"
import { SpiritZone } from "./spirit-zone"
import { SpiritFaq } from "./spirit-faq"
import { SpiritDemandeDevis } from "./spirit-demande-devis"
import { SpiritFlotteCta } from "./spirit-flotte-cta"
import { SpiritAvis } from "./spirit-avis"
import { SpiritAvisGoogle } from "./spirit-avis-google"
import { resolveTenantReviews, getTenantGoogleRating } from "@/lib/reviews/public"
import { withTenant } from "@/lib/tenant-link"
import { tenantHasPublishedBlog } from "@/lib/blog/server"
import { getSpiritPublicCatalog } from "./public-catalog"
import { spiritPhotoOverrides } from "./service-photos"
import { listNavigationServicePages } from "@/lib/public-site/provider"
import { getPublicSitePrices } from "@/lib/custom-sites/prices.server"
import { buildSpiritFaq, SPIRIT_CITIES, SPIRIT_HERO_H1, SPIRIT_HERO_KICKER } from "./seo-content"
import {
  SPIRIT_SECTIONS,
  SPIRIT_LOGO_FALLBACK,
  type SpiritNavItem,
  type SpiritResolvedContent,
} from "./tokens"

/** Renvoie la valeur seulement si le tenant l'a personnalisée (≠ défaut neutre du socle). */
function nonDefault(value: string | null | undefined, fallback: string): string | null {
  const v = (value ?? "").trim()
  if (!v || v === fallback.trim()) return null
  return v
}

export async function SpiritAcsHome({ data }: { data: CustomSitePublicData }) {
  // Chargement en parallèle — uniquement les données réellement affichées.
  // (Spirit n'affiche PAS de section « prestations » : on ne charge donc pas
  // le catalogue de services ici.)
  const [contact, contentRaw, gallery, photoGallery, reviews, customRequestsRaw, spiritTexts, prices] = await Promise.all([
    data.getContact(),
    data.getContent(),
    data.getGallery(),
    data.getPhotoGallery(),
    data.getReviews(),
    data.getCustomRequestsConfig(),
    data.getSpiritTexts(),
    getPublicSitePrices("spirit-acs"),
  ])

  const content = contentRaw as SpiritResolvedContent
  const customRequests = customRequestsRaw as CustomRequestsConfig
  const quoteTypes = customRequests.enabled ? activeTypes(customRequests) : []
  const quoteEnabled = quoteTypes.length > 0
  // Titre / intro réels du module « Demande personnalisée » (mêmes que /demande).
  const quoteTexts = quoteEnabled ? resolveCustomRequestTexts(customRequests) : null

  const brandName = contact.name?.trim() || data.tenant.name

  // Logo RÉEL du tenant servi via la route sécurisée existante (le contrat
  // expose un PATHNAME Blob, jamais une URL directe). Repli : logo Spirit
  // officiel embarqué (jamais un faux logo typographique).
  const logoSrc = data.tenant.logoUrl
    ? `/api/company-logo?company=${encodeURIComponent(data.tenant.slug)}`
    : SPIRIT_LOGO_FALLBACK

  // Textes d'introduction : on n'affiche QUE le contenu réellement personnalisé
  // par le tenant (on masque les phrases marketing par défaut du socle).
  const galleryIntro = nonDefault(content.gallery.intro, SITE_CONTENT_DEFAULTS.gallery.intro)
  const reviewsIntro = nonDefault(content.reviews.intro, SITE_CONTENT_DEFAULTS.reviews.intro)

  const hasGallery = gallery.length > 0
  const hasPhotoGallery = photoGallery.length > 0

  // Avis : on passe désormais par le résolveur CENTRAL `resolveTenantReviews`
  // (le même que le site standard `/avis`), au lieu de n'afficher que les avis
  // manuels. Il respecte la SOURCE choisie par le tenant dans l'admin :
  //   - « manuel » → avis DetailFlow saisis (déjà chargés, réutilisés) ;
  //   - « google » → avis Google réels de la fiche (jamais un simple lien
  //     supposé contenir des avis ; aucune donnée inventée).
  // Isolation : `data.tenant.id` est le companyId résolu côté serveur.
  // languageCode: "fr" → avis Google en FRANÇAIS pour Spirit (texte localisé +
  // dates relatives « il y a … »). N'affecte que Spirit ; les autres tenants
  // n'envoient pas de langue et conservent leur comportement actuel.
  const reviewsResolved = await resolveTenantReviews(data.tenant.id, {
    manualReviews: reviews,
    languageCode: "fr",
  })
  const hasManualReviews = reviewsResolved.source === "manual" && reviewsResolved.reviews.length > 0
  const hasGoogleReviews =
    reviewsResolved.source === "google" &&
    reviewsResolved.data != null &&
    (typeof reviewsResolved.data.rating === "number" || reviewsResolved.data.reviews.length > 0)
  // La section avis n'apparaît que si elle est activée ET qu'il y a réellement
  // quelque chose à montrer (aucun espace vide, aucun placeholder).
  const hasReviews = content.reviews.enabled && (hasManualReviews || hasGoogleReviews)

  // Note GLOBALE Google réelle pour la présentation compacte du hero,
  // INDÉPENDANTE de la source d'avis affichée. Si les avis viennent déjà de
  // Google, on réutilise la fiche déjà chargée (zéro appel supplémentaire) ;
  // sinon on résout la note via le Place ID configuré (fiche en cache). Null si
  // aucun établissement Google n'est configuré / note indisponible → masquée.
  const googleRating =
    reviewsResolved.source === "google" &&
    reviewsResolved.data &&
    typeof reviewsResolved.data.rating === "number"
      ? { rating: reviewsResolved.data.rating, url: reviewsResolved.data.googleMapsUri }
      : await getTenantGoogleRating(data.tenant.id, { languageCode: "fr" })

  // Lien tenant-aware vers une page de prestation dédiée. Conserve
  // `?tenant=slug` tant que le domaine personnalisé n'est pas connecté ; sur le
  // futur domaine, ce paramètre est simplement ignoré (host = tenant).
  const serviceHref = (slug: string) => withTenant(`/prestations/${slug}`, data.tenant.slug)

  // Lien « Réserver » d'une carte : ouvre le configurateur inline (accueil)
  // avec la prestation PRÉSÉLECTIONNÉE via `?prestation=<slug>` (le
  // configurateur ramène automatiquement la céramique vers le parcours
  // combiné). Même moteur unique que le CTA global — aucun configurateur dédié.
  const reserveHref = (slug: string) =>
    withTenant(`/?prestation=${encodeURIComponent(slug)}#${SPIRIT_SECTIONS.demandeDevis}`, data.tenant.slug)

  // SOURCE DE VÉRITÉ UNIQUE (Phase 2) : les prestations affichées en grille ET
  // les liens découvrables proviennent du même catalogue public que le sitemap,
  // le maillage et la route [service]. Plus aucune liste en dur : une page non
  // publiée / hors navigation disparaît partout de façon cohérente.
  const publicCatalog = getSpiritPublicCatalog()
  // La grille commerciale affiche EXACTEMENT 5 familles : la « protection
  // céramique » n'y figure pas comme carte autonome (intégrée à « Polissage &
  // protection céramique »). Sa PAGE SEO dédiée et son URL restent inchangées
  // (elle demeure dans le catalogue, le sitemap et le maillage interne).
  // Photos choisies dans l'admin (L32) ; sans photo, l'image d'origine reste.
  const photos = spiritPhotoOverrides(data.tenant.slug, spiritTexts.servicePhotos)
  const navServices = listNavigationServicePages(publicCatalog)
    .filter((page) => page.slug !== "protection-ceramique")
    .map((p) => {
      const photo = photos.services[p.slug]
      return photo ? { ...p, image: photo.src, imageAlt: photo.alt } : p
    })
  const hasPrestations = navServices.length > 0

  // Navigation par ancres : un lien n'apparaît que si sa section est rendue.
  // La section « Prestations » (familles de services) est toujours rendue.
  const navItemsRaw: (SpiritNavItem | null)[] = [
    hasPrestations ? { id: SPIRIT_SECTIONS.prestations, label: "Prestations" } : null,
    hasGallery ? { id: SPIRIT_SECTIONS.realisations, label: "Réalisations" } : null,
    hasPhotoGallery ? { id: SPIRIT_SECTIONS.galeriePhotos, label: "Galerie" } : null,
    { id: SPIRIT_SECTIONS.apropos, label: "À propos" },
    hasReviews ? { id: SPIRIT_SECTIONS.avis, label: "Avis" } : null,
    quoteEnabled ? { id: SPIRIT_SECTIONS.demandeDevis, label: "Devis" } : null,
    { id: SPIRIT_SECTIONS.faq, label: "FAQ" },
    // L78 (décision L56) : « Blog » avant « Contact » s'il y a au moins un article publié.
    (await tenantHasPublishedBlog()) ? { id: "blog", label: "Blog", route: "/blog" } : null,
    // A4 — « Contact » ouvre la page « /contact » (en haut de page), et non plus
    // l'ancre « #contact » du footer. Navigation Next standard, tenant conservé.
    { id: SPIRIT_SECTIONS.contact, label: "Contact", route: "/contact" },
  ]
  const navItems: SpiritNavItem[] = navItemsRaw.filter((i): i is SpiritNavItem => i !== null)

  // CTA d'en-tête : « Demander un devis » (ancre in-page) vers le vrai
  // formulaire. Repli sur les réalisations puis le contact si le module devis
  // est désactivé — jamais vers /reservation.
  const headerCta = quoteEnabled
    ? { href: `#${SPIRIT_SECTIONS.demandeDevis}`, label: "Demander un devis" }
    : hasGallery
      ? { href: `#${SPIRIT_SECTIONS.realisations}`, label: "Voir nos réalisations" }
      : { href: `#${SPIRIT_SECTIONS.contact}`, label: "Nous contacter" }

  const footerTagline = content.footer.tagline?.trim() || null

  return (
    <SpiritSiteShell
      brandName={brandName}
      logoSrc={logoSrc}
      navItems={navItems}
      ctaHref={headerCta.href}
      ctaLabel={headerCta.label}
      phone={contact.phone}
      phoneRaw={contact.phoneRaw}
      email={contact.email}
      city={contact.city}
      footerTagline={footerTagline}
      immersive
    >
      <SpiritHero
        title={contact.hero.title}
        highlight={contact.hero.highlight}
        subtitle={contact.hero.subtitle}
        quoteEnabled={quoteEnabled}
        hasPrestations={hasPrestations}
        hasGallery={hasGallery}
        city={contact.city}
        googleRating={googleRating?.rating ?? null}
        googleUrl={googleRating?.url ?? null}
        // H1 SEO local — n'est appliqué que si le tenant n'a PAS personnalisé son
        // titre de hero (`contact.hero.title` a priorité dans SpiritHero). On
        // conserve « Prenez soin de votre véhicule » en accroche secondaire.
        seoH1={contact.hero.title ? null : SPIRIT_HERO_H1}
        kicker={SPIRIT_HERO_KICKER}
      />

      {/* Familles de prestations — directement après le hero (les repères de
          réassurance sont désormais intégrés au bas du hero, comme sur la
          maquette validée). La grille est alimentée par le catalogue public
          (source unique) ; chaque carte mène à la PAGE DÉDIÉE (SEO). */}
      {hasPrestations && (
        <SpiritPrestations
          services={navServices}
          serviceHref={serviceHref}
          reserveHref={reserveHref}
          intro={spiritTexts.servicesIntro}
          taglines={spiritTexts.cardTaglines}
        />
      )}

      {hasGallery && content.gallery.enabled && (
        <SpiritRealisations title={content.gallery.title} intro={galleryIntro} items={gallery} />
      )}

      {/* Galerie de photos simples (distincte du comparateur Avant/Après).
          Se masque seule si le tenant n'a aucune photo publiée. */}
      <SpiritGaleriePhotos items={photoGallery} title={spiritTexts.photoGalleryTitle} />

      {/* « Qui sommes-nous ? » — présentation humaine et premium du dirigeant
          (contenu éditorial local Spirit, sémantique <h2>, CTA vers le devis). */}
      <SpiritQuiSommesNous paragraphs={spiritTexts.about} />

      {/* Déroulement en 4 étapes (contenu éditorial local). */}
      <SpiritProcess />

      {/* Zone d'intervention : ville réelle + les 14 communes confirmées
          (SPIRIT_CITIES, source unique ; 5 ouvrent leur page dédiée). */}
      <SpiritZone
        cities={SPIRIT_CITIES}
        city={contact.city}
        text={spiritTexts.zoneText}
        tenantSlug={data.tenant.slug}
        prices={prices}
      />

      {/* Bandeau flotte / professionnels : conduit vers la MÊME demande de devis
          avec le contexte « flotte » (?demande=flotte → formulaire libre du
          configurateur). Rendu uniquement si le module de devis est actif. */}
      {quoteEnabled && (
        <SpiritFlotteCta
          href={withTenant(`/?demande=flotte#${SPIRIT_SECTIONS.demandeDevis}`, data.tenant.slug)}
          heading={spiritTexts.fleetHeading}
          text={spiritTexts.fleetText}
        />
      )}

      {quoteEnabled && (
        <SpiritDemandeDevis
          title={quoteTexts?.title ?? null}
          intro={quoteTexts?.description ?? null}
          types={quoteTypes}
          familyPhotos={photos.families}
          prices={prices}
        />
      )}

      {hasReviews && reviewsResolved.source === "manual" && (
        <SpiritAvis title={content.reviews.title} intro={reviewsIntro} reviews={reviewsResolved.reviews} />
      )}
      {hasReviews && reviewsResolved.source === "google" && reviewsResolved.data && (
        <SpiritAvisGoogle title={content.reviews.title} intro={reviewsIntro} details={reviewsResolved.data} />
      )}

      {/* FAQ (accueil) + FAQPage JSON-LD dont le contenu = FAQ visible. */}
      <SpiritFaq entries={buildSpiritFaq(prices)} background="paper" />
    </SpiritSiteShell>
  )
}
