/**
 * Section « Demander un devis » du site Spirit ACS.
 *
 * Elle EMBARQUE le configurateur progressif `SpiritConfigurator` (Phase 5),
 * qui n'est qu'une UI au-dessus de la Server Action existante
 * `submitCustomRequest` — aucune logique dupliquée, aucun moteur nouveau,
 * aucune source de données inventée. Le configurateur propose aussi un repli
 * vers le formulaire libre historique (`CustomRequestForm`) pour les demandes
 * hors liste (flotte, abonnement…). L'ensemble est RÉ-HABILLÉ aux couleurs
 * Spirit via la classe scopée `.spirit-form-skin` (remap de tokens).
 *
 * Ne s'affiche que si le tenant a activé les demandes personnalisées et qu'au
 * moins un type est actif (contrôlé en amont par `quoteEnabled`).
 */

import type { CustomRequestType } from "@/lib/custom-requests"
import type { SitePrices } from "@/lib/custom-sites/prices"
import { Reveal } from "@/components/ui/reveal"
import { SpiritSplash } from "./spirit-splash"
import { SpiritSentences } from "./spirit-sentences"
import { SPIRIT_SECTIONS } from "./tokens"
import { SpiritConfigurator } from "./configurator/spirit-configurator"
import type { SpiritPhotoOverride } from "./service-photos"

type SpiritDemandeDevisProps = {
  title: string | null
  intro: string | null
  types: CustomRequestType[]
  /** Photos choisies dans l'admin, par famille (L32) ; absentes → images d'origine. */
  familyPhotos?: Record<string, SpiritPhotoOverride>
  /** Tarifs du site (L184) ; absents → tarifs d'origine. */
  prices?: SitePrices
}

export function SpiritDemandeDevis({ title, intro, types, familyPhotos, prices }: SpiritDemandeDevisProps) {
  return (
    <section
      id={SPIRIT_SECTIONS.demandeDevis}
      data-spirit-anchor
      className="relative overflow-hidden bg-[var(--spirit-navy)] py-16 sm:py-20"
    >
      {/* Projection de lavage décorative (spécifique Spirit) */}
      <SpiritSplash className="pointer-events-none absolute -left-10 top-6 h-40 w-40 opacity-30 sm:h-56 sm:w-56" />

      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:gap-14 lg:px-8">
        {/* Colonne présentation */}
        <div className="lg:pt-4">
          <Reveal>
            <p className="spirit-eyebrow">Sur mesure</p>
          </Reveal>
          <Reveal delay={0.06}>
            <h2 className="spirit-title spirit-h2 mt-3 text-balance leading-tight text-white">
              {title?.trim() || "Demander un devis"}
            </h2>
          </Reveal>
          <Reveal delay={0.12}>
            {/* Une phrase par ligne (présentation) : `customRequests.description`
                du tenant (ou le repli du code) n'est jamais réécrit. */}
            <SpiritSentences
              text={
                intro?.trim() ||
                "Un besoin particulier, un véhicule d'exception ou une flotte à entretenir ? Décrivez votre projet : nous vous répondons avec une proposition adaptée."
              }
              className="mt-4 max-w-md text-pretty leading-relaxed text-[color:var(--spirit-muted)]"
            />
          </Reveal>
        </div>

        {/* Colonne configurateur — panneau SOMBRE (extension naturelle du hero,
            fin de la grande carte blanche). `.spirit-form-skin` remappe les
            tokens des sous-composants partagés (uploader, formulaire libre) vers
            la palette sombre Spirit, scopé à ce conteneur uniquement. */}
        <Reveal delay={0.1}>
          <div className="spirit-form-skin rounded-2xl border border-white/10 bg-[var(--spirit-navy-2)] p-5 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.8)] sm:p-7">
            <SpiritConfigurator types={types} familyPhotos={familyPhotos} prices={prices} />
          </div>
        </Reveal>
      </div>
    </section>
  )
}
