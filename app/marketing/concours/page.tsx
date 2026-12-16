import type React from "react"
import type { Metadata } from "next"
import Image from "next/image"
import { notFound } from "next/navigation"
import { ArrowRight, Check } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { Container } from "@/components/marketing/v4/primitives"
import { ConcoursCompte } from "@/components/marketing/v4/concours-compte"
import { ConcoursAgent } from "@/components/marketing/v4/concours-agent"
import { ConcoursAnnee, ConcoursBarre, ConcoursFlocon, ConcoursNeige } from "@/components/marketing/v4/concours-effets"
import { concoursPublie } from "@/lib/marketing/concours-noel"

/**
 * Concours de Noël 2026 : page publiée automatiquement le 14 décembre à 17 h 30 (heure de Paris), avec le reel de lancement.
 * Avant cette date, la page répond 404 pour tout le monde. Rendu à chaque visite pour que
 * l'ouverture ne dépende d'aucun redéploiement.
 */
export const dynamic = "force-dynamic"

const INSTA = "https://www.instagram.com/detailfl0w/"
const TITLE = "Concours de Noël : gagnez votre agent IA pour 2027 | DetailFlow"
const DESCRIPTION =
  "Concours de Noël réservé aux detailers : gagnez un agent IA qui travaille pour votre entreprise pendant un an, d'une valeur de plus de 2 500 €, et un pack découverte Algopure. Participation jusqu'au 24 décembre à 18 h."

/** Aperçu avant l'ouverture (validation par Clément), jamais indexé. */
const APERCU = "noel2026"
type Props = { searchParams: Promise<{ apercu?: string }> }

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const apercu = (await searchParams).apercu === APERCU
  if (!concoursPublie() && !apercu) return { title: "Page introuvable", robots: { index: false, follow: false } }
  if (!concoursPublie()) return { title: { absolute: TITLE }, robots: { index: false, follow: false } }
  return {
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: "/concours" },
    openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/concours", locale: "fr_FR" },
    twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  }
}

const ETAPES = [
  { t: "Abonnez-vous à @detailfl0w", d: "Sur Instagram, c’est là que le gagnant sera annoncé." },
  { t: "Likez le reel du concours", d: "Le reel du Père Noël, épinglé en haut du profil, publié le 14 décembre au soir." },
  {
    t: "Taguez 3 detailers en commentaire du reel",
    d: "Trois vrais professionnels du detailing. Jusqu’à 5 commentaires par personne, chacun avec 3 detailers différents.",
  },
  { t: "Partagez le reel en story", d: "En mentionnant @detailfl0w, pour que nous voyions votre participation." },
]

const LOT = [
  "Un agent IA conçu pour votre entreprise de detailing : vos prestations, vos prix, votre façon de parler à vos clients",
  "La mise en place complète et les réglages, faits pour vous",
  "Un an d’agent et de suivi inclus",
  "Il répond à vos clients, prépare vos devis, relance, publie sur vos réseaux et vous propose des actions pour développer votre activité",
  "Vous fixez les règles, il s’occupe du reste : il vous demande seulement ce que vous voulez valider",
  "Vous le pilotez dans une simple discussion, et vous décidez de ce qu’il peut voir",
]

const CALENDRIER = [
  { d: "14 décembre, 17 h 30", t: "Ouverture du concours sur Instagram" },
  { d: "24 décembre, 18 h", t: "Fin des participations" },
  { d: "24 décembre, 19 h", t: "Tirage au sort et gagnant révélé en story" },
  { d: "Janvier 2027", t: "Étude de vos besoins, mise en place de votre agent, puis il travaille en autonomie" },
]

const FAQ = [
  {
    q: "Qui peut participer ?",
    a: "Les detailers professionnels majeurs, installés en Europe. La participation est gratuite et sans obligation d’achat.",
  },
  {
    q: "Comment est choisi le gagnant ?",
    a: "Par tirage au sort parmi les participations valides, le 24 décembre à 19 h. Seule la participation tirée au sort est vérifiée : abonnement, like, 3 vrais detailers tagués et story partagée.",
  },
  {
    q: "L’agent est-il prêt dès le tirage ?",
    a: "Non : nous commençons par étudier votre activité, votre organisation et vos clients, puis nous le programmons pour vous. Une fois en place, il travaille en autonomie et vous gardez les commandes.",
  },
  {
    q: "Où fonctionne l’agent ?",
    a: "Dans une discussion privée, sur Discord : vous lui parlez comme à un collaborateur, depuis votre téléphone ou votre ordinateur.",
  },
  {
    q: "Que contient le pack découverte Algopure ?",
    a: "Un rénovateur plastique intérieur RP-I et un nettoyant multi-surfaces intérieur MS-I, en 500 ml, parfum coton, de notre partenaire Algopure.",
  },
  { q: "Ce concours est-il lié à Instagram ?", a: "Non. Il n’est ni organisé, ni parrainé, ni géré par Instagram ou Meta." },
  { q: "Où lire le règlement ?", a: "Juste en dessous de ces questions : ouvrez « Le règlement complet »." },
]

/** Règlement du concours (14/12/2026, Clément : lancement par le reel, fin le 24/12 à 18 h, tirage à 19 h). */
const REGLEMENT = [
  {
    t: "1. Organisateur",
    d: "Le concours est organisé par DetailFlow, entreprise individuelle de Clément Roig (SIRET 931 535 587 00014), 200 rue la Pièce, 01170 Chevry, France, en partenariat avec Algopure. Il n’est ni organisé, ni parrainé, ni géré par Instagram ou Meta.",
  },
  {
    t: "2. Dates",
    d: "Le concours se déroule sur le compte Instagram @detailfl0w du 14 décembre 2026 à 17 h 30 au 24 décembre 2026 à 18 h (heure de Paris). Les participations reçues en dehors de ces dates ne sont pas prises en compte.",
  },
  {
    t: "3. Qui peut participer",
    d: "Toute personne majeure exerçant une activité professionnelle de detailing automobile en Europe, avec un compte Instagram public. La participation est gratuite et sans obligation d’achat. Les personnes ayant participé à l’organisation du concours ne peuvent pas participer.",
  },
  {
    t: "4. Comment participer",
    d: "S’abonner à @detailfl0w, aimer le reel du concours publié le 14 décembre 2026, identifier en commentaire de ce reel trois professionnels du detailing différents, et partager le reel en story en mentionnant @detailfl0w. Chaque commentaire valable compte comme une participation, dans la limite de cinq commentaires par personne, chacun avec trois detailers différents.",
  },
  {
    t: "5. Désignation du gagnant",
    d: "Le 24 décembre 2026 à 19 h, un gagnant est tiré au sort parmi les participations valables, ainsi que des suppléants. Seule la participation tirée au sort est vérifiée. Le gagnant est annoncé en story sur @detailfl0w et contacté en message privé. Sans réponse de sa part dans les 7 jours, ou si sa participation n’est pas valable, le lot revient au suppléant suivant.",
  },
  {
    t: "6. Le lot",
    d: "Un agent IA conçu pour l’entreprise du gagnant, avec la mise en place et un an d’utilisation et de suivi, d’une valeur de 2 490 €, ainsi qu’un pack découverte Algopure (un rénovateur plastique intérieur RP-I et un nettoyant multi-surfaces intérieur MS-I, 500 ml chacun) d’une valeur de 52,90 €. La valeur totale est de 2 542,90 €. L’étude des besoins et la mise en place de l’agent commencent en janvier 2027. Le lot n’est ni échangeable, ni remboursable, ni convertible en argent.",
  },
  {
    t: "7. Données personnelles",
    d: "Seuls le nom de compte Instagram des participants et le contenu de leurs commentaires sont utilisés, uniquement pour gérer le concours. Les coordonnées du gagnant servent à la remise du lot. Les données des participants sont supprimées à la fin du concours, sauf celles du gagnant, nécessaires à la mise en place de son agent. Chacun peut demander l’accès à ses données ou leur suppression en écrivant à @detailfl0w.",
  },
  {
    t: "8. Modification et responsabilité",
    d: "L’organisateur peut écourter, prolonger ou annuler le concours en cas de force majeure ou de fraude, en le signalant sur @detailfl0w. Une participation frauduleuse ou faite avec de faux comptes est écartée. L’organisateur n’est pas responsable d’un problème technique d’Instagram empêchant une participation.",
  },
  {
    t: "9. Droit applicable",
    d: "Le présent règlement est soumis au droit français. Toute question peut être adressée en message privé à @detailfl0w.",
  },
]

/** Direction artistique de l'animation de référence (fond bleu nuit, bleu électrique, halos). */
const DA = {
  "--background": "oklch(0.16 0.006 265)",
  "--foreground": "oklch(0.97 0 0)",
  "--card": "oklch(0.2 0.007 265)",
  "--card-foreground": "oklch(0.97 0 0)",
  "--primary": "oklch(0.68 0.17 250)",
  "--primary-foreground": "oklch(0.16 0.006 265)",
  "--secondary": "oklch(0.27 0.008 265)",
  "--muted": "oklch(0.27 0.008 265)",
  "--muted-foreground": "oklch(0.72 0.01 265)",
  "--border": "oklch(1 0 0 / 10%)",
  "--ring": "oklch(0.68 0.17 250)",
} as React.CSSProperties

const DA_CSS = `
@keyframes concours-pulse { 50% { box-shadow: 0 0 0 6px rgb(52 211 153 / 0.08) } }
.concours-da .agent-dot { box-shadow: 0 0 0 4px rgb(52 211 153 / 0.18); animation: concours-pulse 2s ease-in-out infinite }
@keyframes concours-scroll { 0% { transform: translateY(-6px); opacity: 0 } 40% { opacity: 1 } 100% { transform: translateY(10px); opacity: 0 } }
.concours-da .scroll-hint { animation: concours-scroll 1.6s ease-in-out infinite }
@keyframes concours-couvercle { 0%,70%,100% { transform: none } 80% { transform: translateY(-10px) rotate(-4deg) } 90% { transform: translateY(-4px) rotate(2deg) } }
.concours-da .couvercle { animation: concours-couvercle 3.2s ease-in-out infinite }
@keyframes concours-tic { 0% { transform: translateY(-40%); opacity: 0 } 100% { transform: none; opacity: 1 } }
.concours-da .tic { display: inline-block; animation: concours-tic .45s ease }
.concours-da .jour-cle::before { background: var(--primary); border-color: var(--primary); box-shadow: 0 0 0 6px rgb(61 155 255 / .18), 0 0 22px rgb(61 155 255 / .7) }
@media (prefers-reduced-motion: reduce) { .concours-da .agent-dot, .concours-da .scroll-hint, .concours-da .couvercle, .concours-da .tic { animation: none } }
`

const PACK = [
  { src: "/marketing/concours/algopure-rp-i.png", n: "RP-I", d: "Rénovateur plastique intérieur" },
  { src: "/marketing/concours/algopure-ms-i.png", n: "MS-I", d: "Nettoyant multi-surfaces intérieur" },
]

export default async function ConcoursPage({ searchParams }: Props) {
  const now = Date.now()
  const apercu = (await searchParams).apercu === APERCU
  if (!concoursPublie(now) && !apercu) notFound()

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  }

  return (
    <div className="concours-da bg-background text-foreground" style={DA}>
      <style dangerouslySetInnerHTML={{ __html: DA_CSS }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <section className="relative overflow-hidden pb-16 pt-32 md:min-h-[100svh] md:pb-24 md:pt-40">
        <div aria-hidden="true" className="pointer-events-none absolute -left-24 top-24 size-80 rounded-full bg-[#d52b1e]/20 blur-[120px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-64 size-96 rounded-full bg-primary/15 blur-[130px]" />
        <ConcoursNeige />
        <ConcoursFlocon className="absolute -right-[30%] top-[4%] w-[90vw] opacity-30 md:-right-[6%] md:top-[12%] md:w-[min(56vw,620px)] md:opacity-90" />
        <Container className="relative">
          <span className="inline-flex rounded-full bg-[#b3261e] px-4 py-1.5 text-sm font-semibold text-white">
            Concours de Noël, réservé aux detailers
          </span>
          <h1 className="mt-6 max-w-4xl text-balance text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
            Gagnez votre agent IA pour <ConcoursAnnee />
          </h1>
          <p className="mt-5 max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">
            Il vous fait gagner des heures chaque semaine pendant un an : messages, devis, relances, réseaux. Valeur :
            plus de 2 500 €, avec le pack découverte de notre partenaire Algopure.
          </p>
          <div id="concours-ctas" className="mt-8 flex flex-wrap gap-3">
            <a
              href={INSTA}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground shadow-[0_10px_30px_rgb(61_155_255/0.35)]"
            >
              Participer sur Instagram <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <a
              href="#participer"
              className="inline-flex h-12 items-center rounded-full border border-border px-6 text-[15px] font-semibold transition-colors hover:bg-secondary"
            >
              Voir comment participer
            </a>
          </div>
          <div className="mt-9">
            <p className="mb-3 text-sm font-medium text-muted-foreground">Fin des participations dans</p>
            <ConcoursCompte initialNow={now} />
          </div>
        </Container>
      </section>

      <section id="participer" aria-labelledby="participer-titre" className="scroll-mt-24 py-16 md:py-20">
        <Container>
          <h2 id="participer-titre" className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            Comment participer
          </h2>
          <ol className="mt-10 grid gap-x-8 gap-y-8 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-4">
            {ETAPES.map((e, i) => (
              <li key={e.t}>
                <span className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
                    {i + 1}
                  </span>
                  <span aria-hidden="true" className="font-mono text-sm tracking-[0.2em] text-primary/60">
                    {(i + 1).toString(2).padStart(2, "0")}
                  </span>
                </span>
                <h3 className="mt-5 text-lg font-semibold">{e.t}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{e.d}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section aria-labelledby="lot" className="py-16 md:py-20">
        <Container className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
          <div>
            <h2 id="lot" className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
              Ce que vous gagnez
            </h2>
            <p className="mt-3 text-xl font-semibold text-primary">Un agent IA sur mesure, d’une valeur de plus de 2 500 €</p>
            <ul className="mt-6 flex flex-col gap-4">
              {LOT.map((x) => (
                <li key={x} className="flex gap-3 leading-relaxed">
                  <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <Reveal className="rounded-3xl border border-border bg-card p-6 md:p-8">
            <p className="text-sm font-medium text-muted-foreground">En bonus, de notre partenaire</p>
            <h3 className="mt-1 text-2xl font-semibold">
              <a href="https://algopure.fr/" target="_blank" rel="noopener" className="underline-offset-4 hover:underline">Le pack découverte Algopure</a>
            </h3>
            <div className="mt-6 grid grid-cols-2 gap-4">
              {PACK.map((p) => (
                <figure key={p.n} className="flex flex-col items-center rounded-2xl bg-white p-3">
                  <Image src={p.src} alt={`Algopure ${p.n}, ${p.d}, 500 ml`} width={320} height={800} className="h-52 w-auto object-contain" />
                  <figcaption className="mt-2 text-center text-sm font-medium text-neutral-800">
                    {p.n}, {p.d.toLowerCase()}
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="mt-4 flex items-end justify-between gap-4">
              <p className="text-sm text-muted-foreground">500 ml chacun, parfum coton.</p>
              <div aria-hidden="true" className="relative h-16 w-20 shrink-0">
                <span className="absolute inset-x-0 bottom-0 top-5 rounded-lg border border-white/15 bg-[#1d2740]">
                  <span className="absolute inset-y-0 left-1/2 w-2.5 -translate-x-1/2 bg-[#b3261e]" />
                </span>
                <span className="couvercle absolute -inset-x-1 top-3 h-3.5 rounded-md border border-white/20 bg-[#26324f]">
                  <span className="absolute inset-y-0 left-1/2 w-2.5 -translate-x-1/2 bg-[#b3261e]" />
                </span>
              </div>
            </div>
          </Reveal>
        </Container>
      </section>

      <ConcoursAgent />

      <section aria-labelledby="calendrier" className="py-16 md:py-20">
        <Container className="max-w-3xl">
          <h2 id="calendrier" className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            Le calendrier
          </h2>
          <ol className="mt-8 divide-y divide-border border-y border-border">
            {CALENDRIER.map((c) => (
              <li key={c.d} className="grid gap-1 py-5 sm:grid-cols-[220px_1fr] sm:gap-8">
                <span className={c.d.endsWith("19 h") ? "font-semibold text-primary" : "font-semibold"}>{c.d}</span>
                <span className="text-muted-foreground">{c.t}</span>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section aria-labelledby="faq-concours" className="py-16 md:py-20">
        <Container className="max-w-3xl">
          <h2 id="faq-concours" className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            Questions fréquentes
          </h2>
          <div className="mt-8 divide-y divide-border border-y border-border">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {f.q}
                  <span aria-hidden="true" className="text-primary transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
          <details className="group mt-8 rounded-2xl border border-border bg-card/60 px-5 py-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
              Le règlement complet
              <span aria-hidden="true" className="text-primary transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="mt-4 flex flex-col gap-5 pb-2">
              {REGLEMENT.map((a) => (
                <div key={a.t}>
                  <h3 className="font-semibold">{a.t}</h3>
                  <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{a.d}</p>
                </div>
              ))}
            </div>
          </details>
        </Container>
      </section>

      <section className="pb-24 pt-8">
        <Container className="max-w-3xl">
          <div className="relative overflow-hidden rounded-3xl border border-primary/40 bg-card p-8 text-center md:p-12">
            <ConcoursNeige densite={0.6} />
            <h2 className="text-balance text-3xl font-semibold tracking-tight">À vous de jouer</h2>
            <p className="mt-3 text-muted-foreground">Participations jusqu’au 24 décembre à 18 h. Gagnant révélé le soir même, à 19 h.</p>
            <a
              href={INSTA}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
            >
              Participer sur Instagram <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </Container>
      </section>
      <ConcoursBarre cible="concours-ctas" href={INSTA} />
    </div>
  )
}
