import { marketing } from "@/config/marketing"
import { siteConfig } from "@/config/site"
import { BRAND_ASSETS, INSTAGRAM_URL } from "@/lib/brand"
import { getCommercialPlansAt } from "@/lib/pricing/plans"
import { MARKETING_MAINTENANCE_ENABLED } from "@/lib/marketing/maintenance"
import { MaintenanceScreen } from "@/components/marketing/maintenance-screen"
import { Hero } from "@/components/marketing/v4/hero"
import { Partners } from "@/components/marketing/v4/partners"
import { Problem } from "@/components/marketing/v4/problem"
import { BookingSection } from "@/components/marketing/v4/booking-section"
import { Planning } from "@/components/marketing/v4/planning"
import { Bento } from "@/components/marketing/v4/bento"
import { Website } from "@/components/marketing/v4/website"
import { CaseStudy } from "@/components/marketing/v4/case-study"
import { CustomizeSection } from "@/components/marketing/v4/customize-section"
import { Invoicing } from "@/components/marketing/v4/invoicing"
import { Mobile } from "@/components/marketing/v4/mobile"
import { Detailing } from "@/components/marketing/v4/detailing"
import { Compare } from "@/components/marketing/v4/compare"
import { Pricing } from "@/components/marketing/v4/pricing"
import { Faq } from "@/components/marketing/v4/faq"
import { FinalCta } from "@/components/marketing/v4/final-cta"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"
import { FlowSection } from "@/components/marketing/v4/flow-section"

/**
 * Landing DetailFlow.fr (domaine racine) — v4.
 *
 * Server Component : seuls la navigation, la démo de réservation, la démo de
 * personnalisation et les révélations au scroll sont des îlots client.
 * Narration : produit → problème → réservation → planning → modules → site →
 * administration → facturation → mobile → métier → avant/après → tarifs → FAQ.
 *
 * JSON-LD : uniquement des informations réellement présentes (aucune note,
 * aucun avis, aucun chiffre inventé).
 */

const url = siteConfig.seo.url

const buildJsonLd = (now: Date) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${url}/#organization`,
      name: marketing.brand.name,
      url,
      description: marketing.brand.tagline,
      logo: `${url}${BRAND_ASSETS.logo512}`,
      sameAs: [INSTAGRAM_URL],
    },
    {
      "@type": "WebSite",
      "@id": `${url}/#website`,
      name: marketing.brand.name,
      url,
      inLanguage: "fr-FR",
      publisher: { "@id": `${url}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${url}/#software`,
      name: marketing.brand.name,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url,
      description:
        "DetailFlow est un logiciel de gestion pour les professionnels du detailing automobile : site internet, réservation en ligne, planning, clients et véhicules, acomptes, facturation et avoirs.",
      publisher: { "@id": `${url}/#organization` },
      // L190 : prix lus dans `plans.ts` à la date du jour (mensuels, hors taxes). Ni note ni avis.
      offers: getCommercialPlansAt(now).map((plan) => ({
        "@type": "Offer",
        name: plan.name,
        price: (plan.monthlyPriceCents / 100).toFixed(2),
        priceCurrency: "EUR",
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: (plan.monthlyPriceCents / 100).toFixed(2),
          priceCurrency: "EUR",
          unitCode: "MON",
          valueAddedTaxIncluded: false,
        },
        url,
      })),
    },
    {
      "@type": "FAQPage",
      "@id": `${url}/#faq`,
      mainEntity: getLandingFaq(now).map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
})

export default function MarketingPage() {
  // MODE MAINTENANCE (vitrine marketing uniquement) : on court-circuite la
  // landing sans la supprimer.
  if (MARKETING_MAINTENANCE_ENABLED) {
    return <MaintenanceScreen />
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(buildJsonLd(new Date())) }} />
      <Hero />
      <FlowSection />
      <Partners />
      <Problem />
      <BookingSection />
      <Planning />
      <Bento />
      <Website />
      <CaseStudy />
      <CustomizeSection />
      <Invoicing />
      <Mobile />
      <Detailing />
      <Compare />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  )
}
