import type React from "react"
import type { Metadata } from "next"
import Image from "next/image"
import { notFound } from "next/navigation"
import { ArrowRight, Check } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { Container } from "@/components/marketing/v4/primitives"
import { ConcoursCompte } from "@/components/marketing/v4/concours-compte"
import { ConcoursAgent } from "@/components/marketing/v4/concours-agent"
import { concoursPublie } from "@/lib/marketing/concours-noel"

/**
 * Concours de Noël 2026 : page publiée automatiquement le 14 décembre à 0 h (heure de Paris).
 * Avant cette date, la page répond 404 pour tout le monde. Rendu à chaque visite pour que
 * l'ouverture ne dépende d'aucun redéploiement.
 */
export const dynamic = "force-dynamic"

const INSTA = "https://www.instagram.com/detailfl0w/"
const TITLE = "Concours de Noël : gagnez votre agent IA pour 2027 | DetailFlow"
const DESCRIPTION =
  "Concours de Noël réservé aux detailers : gagnez un agent IA qui gère votre entreprise pendant un an, d'une valeur de plus de 2 500 €, et un pack découverte Algopure. Participation jusqu'au 24 décembre."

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
  { t: "Likez le post du concours", d: "Le post épinglé en haut du profil, publié le 14 décembre." },
  {
    t: "Taguez 3 detailers en commentaire",
    d: "Trois vrais professionnels du detailing. Jusqu’à 5 commentaires par personne, chacun avec 3 detailers différents.",
  },
  { t: "Partagez le post en story", d: "En mentionnant @detailfl0w, pour que nous voyions votre participation." },
]

const LOT = [
  "Un agent IA conçu pour votre entreprise de detailing : vos prestations, vos prix, votre façon de parler à vos clients",
  "La mise en place complète et les réglages, faits pour vous",
  "Un an d’agent et de suivi inclus",
  "Il répond à vos clients, prépare vos devis, relance, publie sur vos réseaux et vous propose des actions pour développer votre activité",
  "Vous le pilotez dans une simple discussion, et vous décidez de ce qu’il peut voir",
]

const CALENDRIER = [
  { d: "14 décembre", t: "Ouverture du concours sur Instagram" },
  { d: "24 décembre, 23 h 59", t: "Fin des participations" },
  { d: "25 décembre", t: "Tirage au sort et gagnant révélé en story" },
  { d: "Janvier 2027", t: "Étude de vos besoins, mise en place de votre agent, puis il travaille en autonomie" },
]

const FAQ = [
  {
    q: "Qui peut participer ?",
    a: "Les detailers professionnels majeurs, installés en France, en Belgique, en Suisse ou au Luxembourg. La participation est gratuite et sans obligation d’achat.",
  },
  {
    q: "Comment est choisi le gagnant ?",
    a: "Par tirage au sort parmi les participations valides, le 25 décembre. Seule la participation tirée au sort est vérifiée : abonnement, like, 3 vrais detailers tagués, story partagée et numéro d’entreprise (SIRET ou équivalent).",
  },
  {
    q: "L’agent est-il prêt le jour de Noël ?",
    a: "Non : nous commençons par étudier votre activité, votre organisation et vos clients, puis nous le programmons pour vous. Une fois en place, il travaille en autonomie et vous gardez les commandes.",
  },
  {
    q: "Où fonctionne l’agent ?",
    a: "Dans une discussion privée, sur Discord : vous lui parlez comme à un collaborateur, depuis votre téléphone ou votre ordinateur.",
  },
  {
    q: "Que contient le pack découverte Algopure ?",
    a: "Un rénovateur plastique intérieur RP-I et un nettoyant multi-surfaces intérieur MS-I, en 500 ml, parfum coton, offerts par notre partenaire Algopure.",
  },
  { q: "Ce concours est-il lié à Instagram ?", a: "Non. Il n’est ni organisé, ni parrainé, ni géré par Instagram ou Meta." },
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
@media (prefers-reduced-motion: reduce) { .concours-da .agent-dot, .concours-da .scroll-hint { animation: none } }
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

      <section className="relative overflow-hidden pb-16 pt-32 md:pb-24 md:pt-40">
        <div aria-hidden="true" className="pointer-events-none absolute -left-24 top-24 size-80 rounded-full bg-[#d52b1e]/20 blur-[120px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-64 size-96 rounded-full bg-primary/15 blur-[130px]" />
        <Container className="relative">
          <span className="inline-flex rounded-full bg-[#b3261e] px-4 py-1.5 text-sm font-semibold text-white">
            Concours de Noël, réservé aux detailers
          </span>
          <h1 className="mt-6 max-w-4xl text-balance text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
            Gagnez votre agent IA pour 2027
          </h1>
          <p className="mt-5 max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">
            Un agent IA qui gère votre entreprise de detailing à votre place pendant un an, d’une valeur de plus de
            2 500 €, et en bonus le pack découverte de notre partenaire Algopure.
          </p>
          <div className="mt-8">
            <p className="mb-3 text-sm font-medium text-muted-foreground">Fin des participations dans</p>
            <ConcoursCompte initialNow={now} />
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="#participer"
              className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
            >
              Comment participer <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <a
              href={INSTA}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 items-center rounded-full border border-border px-6 text-[15px] font-semibold transition-colors hover:bg-secondary"
            >
              Voir le post sur Instagram
            </a>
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
                <span className="flex size-10 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
                  {i + 1}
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
            <p className="text-sm font-medium text-muted-foreground">En bonus, offert par notre partenaire</p>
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
            <p className="mt-4 text-sm text-muted-foreground">500 ml chacun, parfum coton.</p>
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
                <span className="font-semibold">{c.d}</span>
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
        </Container>
      </section>

      <section className="pb-24 pt-8">
        <Container className="max-w-3xl">
          <div className="rounded-3xl border border-primary/40 bg-card p-8 text-center md:p-12">
            <h2 className="text-balance text-3xl font-semibold tracking-tight">À vous de jouer</h2>
            <p className="mt-3 text-muted-foreground">Participations jusqu’au 24 décembre à 23 h 59. Gagnant révélé le jour de Noël.</p>
            <a
              href={INSTA}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
            >
              Participer sur Instagram <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
              Concours organisé par DetailFlow (ROIG Clément, Chevry, France), en partenariat avec Algopure. Règlement
              complet sur simple message à @detailfl0w. Ce concours n’est ni organisé ni parrainé par Instagram ou Meta.
            </p>
          </div>
        </Container>
      </section>
    </div>
  )
}
