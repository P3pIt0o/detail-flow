/**
 * Section « Zone d'intervention » (SEO local raisonnable). Composant serveur.
 *
 * Direction visuelle alignée sur la MAQUETTE VALIDÉE : fond bleu nuit (navy) en
 * CONTINUITÉ directe avec la section « processus » qui la précède (aucune
 * rupture blanche). Le contenu est présenté dans une carte sombre centrée —
 * pictogramme cyan, eyebrow cyan, gros titre blanc (la ville réelle) puis texte
 * gris bleuté.
 *
 * `city`   : ville RÉELLE du tenant (jamais inventée) → sert de titre.
 * `cities` : communes RÉELLEMENT confirmées. Si vide, aucune liste n'est
 *            affichée (aucune commune inventée) : seul le texte de base est rendu.
 */

import Link from "next/link"
import { MapPin } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { withTenant } from "@/lib/tenant-link"
import { SPIRIT_ANCHOR_PRIMARY, SPIRIT_SECTIONS } from "./tokens"
import {
  SPIRIT_ZONE_PATH,
  SPIRIT_ZONE_TEXT,
  spiritCityPageFor,
  spiritCityPath,
  spiritZoneTextileNote,
} from "./seo-content"
import { SPIRIT_DEFAULT_PRICES } from "./prices"
import type { SitePrices } from "@/lib/custom-sites/prices"

export function SpiritZone({
  cities,
  city,
  text,
  tenantSlug = null,
  prices = SPIRIT_DEFAULT_PRICES,
}: {
  cities: readonly string[]
  city?: string | null
  /** Texte effectif de la zone (override → `SPIRIT_ZONE_TEXT`). */
  text?: string
  /** Slug du tenant (liens internes, `?tenant=` préservé hors domaine personnalisé). */
  tenantSlug?: string | null
  prices?: SitePrices
}) {
  // Titre = ville réelle du tenant + « et alentours » (aucune géographie
  // inventée). Repli neutre si la ville n'est pas renseignée.
  const heading = city?.trim() ? `${city.trim()} et alentours` : "Notre zone d'intervention"

  return (
    <section id={SPIRIT_SECTIONS.zone} data-spirit-anchor className="bg-[var(--spirit-navy)] text-white">
      <div className="mx-auto max-w-4xl px-4 pb-16 pt-2 sm:px-6 lg:px-8 lg:pb-24">
        <Reveal>
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[var(--spirit-navy-2)] px-6 py-10 text-center shadow-[0_30px_80px_-40px_rgba(0,0,0,0.8)] sm:px-10 sm:py-12">
            <span
              className="inline-flex size-11 items-center justify-center rounded-full bg-[color:var(--spirit-teal)]/15 text-[var(--spirit-teal)]"
              aria-hidden="true"
            >
              <MapPin className="size-6" />
            </span>
            <p className="spirit-eyebrow mt-4">Zone d&apos;intervention</p>
            <h2 className="spirit-title spirit-h2 mt-2 text-balance leading-[1.05] text-white">{heading}</h2>
            <p className="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-[color:var(--spirit-muted)]">
              {text ?? SPIRIT_ZONE_TEXT}
            </p>

            {cities.length > 0 && (
              <ul className="mt-6 flex flex-wrap justify-center gap-2" aria-label="Communes desservies">
                {cities.map((c) => {
                  // Les 5 communes ayant une page dédiée sont cliquables (L85).
                  const page = spiritCityPageFor(c)
                  return page ? (
                    <li key={c}>
                      <Link
                        href={withTenant(spiritCityPath(page.slug), tenantSlug)}
                        className="inline-block rounded-full bg-white/5 px-3 py-1 text-sm font-medium text-white ring-1 ring-[var(--spirit-teal)] transition-colors hover:bg-[var(--spirit-teal)]/15"
                      >
                        {c}
                      </Link>
                    </li>
                  ) : (
                    <li
                      key={c}
                      className="rounded-full bg-white/5 px-3 py-1 text-sm text-[color:var(--spirit-muted)] ring-1 ring-white/10"
                    >
                      {c}
                    </li>
                  )
                })}
              </ul>
            )}

            <p className="mt-5">
              <Link
                href={withTenant(SPIRIT_ZONE_PATH, tenantSlug)}
                className="text-sm font-medium text-[color:var(--spirit-teal)] hover:underline"
              >
                Voir la zone d&apos;intervention<span aria-hidden="true"> →</span>
              </Link>
            </p>

            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[color:var(--spirit-muted)]/90">
              {spiritZoneTextileNote(prices)}
            </p>

            <div className="mt-7 flex justify-center">
              <a href={`#${SPIRIT_SECTIONS.demandeDevis}`} className={SPIRIT_ANCHOR_PRIMARY}>
                Demander un devis
              </a>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
