/**
 * Avant / après et galerie CLEANYZER — vraies photos de Tom
 * (/public/custom-sites/cleanyzer/realisations). Scopé `.cleanyzer`.
 * Prix affichés : lus dans content.ts (option rénovation des optiques) ; le siège renvoie
 * à la formule Excellence intérieur, sans chiffre ajouté.
 */

import Image from "next/image"
import { ClzLink as Link } from "./clz-link"
import { ArrowRight } from "lucide-react"
import { EXTERIEUR_OPTIONS } from "./content"
import { ClzCompareSlider } from "./compare-slider"
import { CLZ_OPTIQUES_SLUG } from "./seo-content"
import { clzPath } from "./tokens"
import "./prestations-film.css"

const BASE = "/custom-sites/cleanyzer/realisations"

/** Prix de l'option « Rénovation optiques de phares » (barème, content.ts). */
const OPTIQUES = EXTERIEUR_OPTIONS.find((o) => o.key === "renovation-optiques")?.price

const OPTIQUES_LINK = { label: "Découvrir la rénovation des phares", href: clzPath(`/prestations/${CLZ_OPTIQUES_SLUG}`) }

export type ClzPair = {
  before: string
  after: string
  altBefore: string
  altAfter: string
  title: string
  detail: string
  kind: "interieur" | "exterieur"
  /** Prestation à page dédiée illustrée par cette paire. */
  service?: "optiques"
  link?: { label: string; href: string }
}

export const PAIRS: ClzPair[] = [
  {
    before: "phare-avant-1",
    after: "phare-apres-1",
    altBefore: "Phare avant jauni et opaque, avant rénovation",
    altAfter: "Même phare redevenu transparent après rénovation",
    title: "Rénovation des optiques de phares",
    detail: `Option extérieure · ${OPTIQUES} €`,
    kind: "exterieur",
    service: "optiques",
    link: OPTIQUES_LINK,
  },
  {
    before: "phare-avant-2",
    after: "phare-apres-2",
    altBefore: "Phare LED voilé sur une citadine noire, avant rénovation",
    altAfter: "Même phare LED transparent après rénovation, carrosserie noire brillante",
    title: "Rénovation des optiques de phares",
    detail: `Option extérieure · ${OPTIQUES} €`,
    kind: "exterieur",
    service: "optiques",
    link: OPTIQUES_LINK,
  },
  {
    before: "siege-avant",
    after: "siege-apres",
    altBefore: "Siège en tissu beige taché et moquette sale avant nettoyage",
    altAfter: "Même siège beige propre et uniforme après shampoing",
    title: "Shampoing des sièges et des tapis",
    detail: "Inclus dans la formule Excellence intérieur",
    kind: "interieur",
  },
]

/** Paire ISUZU (vraie intervention) : accueil uniquement, hors PAIRS (pages prestations inchangées).
    Textes repris de l'ancienne section « Le soin en images ». */
export const ISUZU_PAIR: ClzPair = {
  before: "/custom-sites/cleanyzer/isuzu-avant.webp",
  after: "/custom-sites/cleanyzer/isuzu-apres.webp",
  altBefore: "Habitacle, moquette et sièges d'un ISUZU avant le nettoyage intérieur",
  altAfter: "Habitacle, moquette et sièges du même ISUZU après le nettoyage intérieur CLEANYZER",
  title: "Nettoyage intérieur",
  detail: "Sièges, tapis, plastiques et recoins",
  kind: "interieur",
}

/** Paire Audi RS3 (L60) : première du slider de l'accueil ; photos 1179×1577 → cadre 3 / 4. */
export const RS3_PAIR: ClzPair = {
  before: "/custom-sites/cleanyzer/avant-apres/rs3-avant.webp",
  after: "/custom-sites/cleanyzer/avant-apres/rs3-apres.webp",
  altBefore: "Audi RS3 pendant le lavage",
  altAfter: "Audi RS3 après le lavage",
  title: "Lavage extérieur",
  detail: "Audi RS3",
  kind: "exterieur",
}

const TOM = "/custom-sites/cleanyzer/avant-apres"

/** Vraies paires de Tom (L72) : photos ≈ 1053×1400 → cadre 3 / 4. Sans prix, sans marque, sans détail ajouté. */
export const TOM_PAIRS: ClzPair[] = [
  {
    before: `${TOM}/moteur-avant.webp`,
    after: `${TOM}/moteur-apres.webp`,
    altBefore: "Compartiment moteur poussiéreux et terne, capot ouvert, avant nettoyage",
    altAfter: "Même compartiment moteur propre, plastiques noirs ravivés, après nettoyage",
    title: "Compartiment moteur",
    detail: "",
    kind: "exterieur",
  },
  {
    before: `${TOM}/sieges-tissu-avant.webp`,
    after: `${TOM}/sieges-tissu-apres.webp`,
    altBefore: "Siège avant en tissu gris clair couvert d'auréoles et de taches",
    altAfter: "Même siège en tissu gris clair uniforme, sans taches, après nettoyage",
    title: "Sièges en tissu : taches",
    detail: "",
    kind: "interieur",
  },
  {
    before: `${TOM}/optiques-avant.webp`,
    after: `${TOM}/optiques-apres.webp`,
    altBefore: "Phare avant d'un utilitaire gris, opaque et jauni, avant rénovation",
    altAfter: "Même phare redevenu transparent après rénovation des optiques",
    title: "Rénovation des optiques",
    detail: "",
    kind: "exterieur",
    service: "optiques",
  },
  {
    before: `${TOM}/habitacle-beige-avant.webp`,
    after: `${TOM}/habitacle-beige-apres.webp`,
    altBefore: "Habitacle beige : siège conducteur taché et moquette pleine de terre, avant nettoyage",
    altAfter: "Même habitacle beige : siège et moquette propres après nettoyage complet",
    title: "Habitacle complet",
    detail: "",
    kind: "interieur",
  },
  {
    before: `${TOM}/utilitaire-avant.webp`,
    after: `${TOM}/utilitaire-apres.webp`,
    altBefore: "Poste de conduite d'un utilitaire couvert de poussière, tapis boueux et housse de siège usée",
    altAfter: "Même poste de conduite dépoussiéré, tapis et sièges propres après nettoyage",
    title: "Utilitaire professionnel",
    detail: "",
    kind: "interieur",
  },
]

/** Accueil (L72, décision de Clément 23/11/2026) : RS3 en premier puis les 5 paires de Tom.
    ISUZU_PAIR et PAIRS restent dans le code (PAIRS sert aux pages prestations ; la page optiques
    ajoute la paire optiques de Tom via OPTIQUES_PAIRS). */
export const AVANT_APRES_PAIRS: ClzPair[] = [RS3_PAIR, ...TOM_PAIRS]

/** Page « rénovation des optiques » (L72, décision de Clément 23/11/2026) : les 2 paires phares
    de PAIRS, puis la paire optiques de Tom. PAIRS n'est pas modifié (page extérieur inchangée). */
export const OPTIQUES_PAIRS: ClzPair[] = [...PAIRS, ...TOM_PAIRS].filter((p) => p.service === "optiques")

/** Nom de fichier de `realisations/`, ou chemin absolu (paire ISUZU). */
export const pairSrc = (name: string) => (name.startsWith("/") ? name : `${BASE}/${name}.webp`)

/** Carte avant / après : comparateur + titre + détail + lien éventuel (HTML natif). */
export function ClzPairCard({ pair, showLink = true, sizes }: { pair: ClzPair; showLink?: boolean; sizes?: string }) {
  return (
    <article data-clz-reveal className="grid gap-2.5">
      <ClzCompareSlider
        before={pairSrc(pair.before)}
        after={pairSrc(pair.after)}
        altBefore={pair.altBefore}
        altAfter={pair.altAfter}
        label={pair.title}
        sizes={sizes}
      />
      <h3 className="mt-1 font-semibold text-[var(--clz-fg)]">{pair.title}</h3>
      {pair.detail && <p className="text-sm text-[var(--clz-muted)]">{pair.detail}</p>}
      {showLink && pair.link && (
        <Link href={pair.link.href} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--clz-blue)] hover:underline">
          {pair.link.label}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </article>
  )
}

const GALLERY = [
  { src: "jante-rs6", alt: "Jante bicolore et étrier rouge d'une Audi RS6 grise", caption: "Audi RS6 · jantes" },
  { src: "gt3rs", alt: "Porsche 911 GT3 RS blanche en atelier", caption: "Porsche 911 GT3 RS" },
  { src: "interieur-911-protections", alt: "Habitacle cuir marron de Porsche 911 avec housse de volant et protection au sol", caption: "Porsche 911 Turbo S · habitacle" },
  { src: "boxster", alt: "Porsche Boxster rouge vue de trois quarts arrière", caption: "Porsche Boxster" },
  { src: "macan-gts", alt: "Porsche Macan GTS gris foncé, jantes noires et étriers rouges", caption: "Porsche Macan GTS" },
  { src: "interieur-macan", alt: "Habitacle de Porsche Macan avec housse de protection sur le volant", caption: "Porsche Macan · habitacle" },
  { src: "coffre", alt: "Coffre arrière moquetté propre d'une Porsche", caption: "Coffre" },
  { src: "aerations", alt: "Aérations rondes et écran de tableau de bord Mercedes", caption: "Aérations et tableau de bord" },
]

/** Première section sous le héros (L28) : avant / après, grille 2 × 2 sur ordinateur, empilée sur mobile. */
export function AvantApresSection() {
  return (
    <section id="avant-apres" className="scroll-mt-20">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6 md:py-28">
        <span className="clz-eyebrow">Avant / après</span>
        <h2 className="clz-display clz-h2 mt-3 max-w-2xl text-balance text-[var(--clz-fg)]">
          Des résultats <span className="clz-accent">qui se voient</span>
        </h2>
        <p className="mt-4 max-w-2xl text-pretty leading-relaxed text-[var(--clz-muted)]">
          Le résultat en images.
        </p>

        <div className="mt-12 grid gap-8 md:grid-cols-2 md:gap-10 lg:max-w-4xl">
          {AVANT_APRES_PAIRS.map((p) => (
            <ClzPairCard key={p.before} pair={p} sizes="(max-width:768px) 100vw, 28rem" />
          ))}
        </div>
      </div>
    </section>
  )
}

/** Galerie des réalisations (reste à sa place ; cible du lien « Réalisations » du menu). */
export function RealisationsTom() {
  return (
    <section id="realisations" className="scroll-mt-20">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6 md:py-28">
        <span className="clz-eyebrow block">Réalisations</span>
        <h2 className="clz-display clz-h2 mt-3 max-w-2xl text-balance text-[var(--clz-fg)]">
          Passées entre <span className="clz-accent">les mains de Tom</span>
        </h2>
        <p className="mt-4 max-w-2xl text-pretty leading-relaxed text-[var(--clz-muted)]">
          Volant, sièges et tapis protégés pendant chaque intervention.
        </p>
        <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4">
          {GALLERY.map((g) => (
            <figure key={g.src} data-clz-reveal className="clz-zoom relative m-0 aspect-[3/4] overflow-hidden rounded-2xl bg-[var(--clz-surface-2)]">
              <Image src={`${BASE}/${g.src}.webp`} alt={g.alt} fill loading="lazy" sizes="(max-width:768px) 50vw, 25vw" className="object-cover" />
              <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2.5 pt-7 text-sm text-white">
                {g.caption}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
