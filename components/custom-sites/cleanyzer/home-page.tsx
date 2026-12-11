/**
 * Page d'accueil CLEANYZER.
 * Ordre (L35, maquette néon validée par Tom) : hero néon → présentation (vidéo de Tom au clic) →
 * avant/après → prestations & tarifs → produits & fournisseurs → visite en images (L55) → univers →
 * prestations au défilement → réalisations → service à domicile → zone → avis → témoignages →
 * FAQ → CTA final. « Derrière CLEANYZER » est remplacée par la présentation sur l'accueil.
 */

import type { CustomSitePublicData } from "@/lib/custom-sites/types"
import { ClzHostShell as CleanyzerShell } from "./site-base"
import { CleanyzerHero } from "./hero"
import { getClzGoogleProof, getClzLiveReviews } from "./google-proof"
import {
  UniversSection,
  PrestationsPreview,
  ServiceADomicile,
  ZoneSection,
  AvisSection,
  TemoignagesSection,
  FaqSection,
  FinalCta,
} from "./home-sections"
import { CLZ_SITE_NAV_ITEMS } from "./nav"
import Link from "next/link"
import { isGiftCardSaleAvailable } from "@/lib/gift-cards/checkout"
import { ClzReveal } from "./motion"
import { PrestationsFilm } from "./prestations-film"
import { VisitVideo } from "./visit-video"
import { ClzPresentation } from "./presentation"
import { ClzFournisseurs } from "./fournisseurs"
import { AvantApresSection, RealisationsTom } from "./realisations-tom"
import { CLZ_FAQ } from "./faq-content"
import { buildFaqJsonLd } from "@/lib/seo/structured-data"

// Contrat public identique à SpiritAcsHome / RozanHome : le tenant est résolu
// côté serveur et injecté ici par le dispatch (registry). `data` est OPTIONNEL
// pour que l'aperçu (`/cleanyzer-preview`) puisse rendre la page sans contexte
// tenant. PHASE VISUELLE : le contenu reste éditorial (content.ts) ; `data`
// sera consommé ultérieurement (prestations/avis/galerie réels par tenant)
// sans changer ce câblage ni impacter les autres tenants.
export async function CleanyzerHome({ data }: { data?: CustomSitePublicData }) {
  // Coordonnées RÉELLES du tenant (DetailFlow) pour le pied de page (NAP).
  // Aperçu sans tenant → aucune coordonnée affichée.
  const contact = data ? await data.getContact() : null
  // L79 : note + nombre d'avis Google en direct (serveur, cache existant), repli sur BRAND.
  const proof = await getClzGoogleProof(data?.tenant.id)
  // L159 : avis Google réels pour le bandeau (même cache, ~1 h) ; null = bandeau masqué.
  const liveReviews = await getClzLiveReviews(data?.tenant.id)
  // FAQPage : EXACTEMENT les questions/réponses affichées dans la section FAQ.
  // L74 : bouton « Offrir » si la vente est ouverte pour ce tenant (aperçu sans tenant : rien).
  const giftCards = data ? await isGiftCardSaleAvailable(data.tenant.id).catch(() => false) : false
  const faqJsonLd = buildFaqJsonLd(CLZ_FAQ.map((e) => ({ question: e.q, answer: e.a })))
  return (
    <CleanyzerShell
      navItems={CLZ_SITE_NAV_ITEMS}
      immersive
      contact={contact ? { phone: contact.phone, phoneRaw: contact.phoneRaw, email: contact.email } : null}
    >
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }}
      />
      <CleanyzerHero rating={proof.rating} reviewCount={proof.reviewCount} />
      {/* L62 : accent néon alterné rouge/bleu par section ; tubes : témoignages + CTA final (+ hero = 3). */}
      <div className="clz-sec clz-sec-red">
        <ClzPresentation />
      </div>
      <div className="clz-sec clz-sec-blue">
        <AvantApresSection />
      </div>
      <div className="clz-sec clz-sec-red">
        <PrestationsPreview />
      </div>
      <div className="clz-sec clz-sec-blue">
        <ClzFournisseurs />
      </div>
      <div className="clz-sec clz-sec-red">
        <VisitVideo />
      </div>
      <div className="clz-sec clz-sec-blue">
        <UniversSection />
      </div>
      <div className="clz-sec clz-sec-red">
        <PrestationsFilm />
      </div>
      <div className="clz-sec clz-sec-blue">
        <RealisationsTom />
      </div>
      <div className="clz-sec clz-sec-red">
        <ServiceADomicile />
      </div>
      <div className="clz-sec clz-sec-blue">
        <ZoneSection />
      </div>
      <div className="clz-sec clz-sec-red">
        <AvisSection liveReviews={liveReviews} />
      </div>
      <div className="clz-sec clz-sec-blue clz-tube">
        <TemoignagesSection />
      </div>
      <div className="clz-sec clz-sec-red">
        <FaqSection />
      </div>
      <div className="clz-sec clz-sec-blue clz-tube">
        <FinalCta />
        {giftCards ? (
          <p className="pb-10 text-center">
            <Link href="/cartes-cadeaux" className="clz-btn clz-btn-ghost !px-7 !py-4 !text-base">
              Offrir une carte cadeau
            </Link>
          </p>
        ) : null}
      </div>
      <ClzReveal />
    </CleanyzerShell>
  )
}
