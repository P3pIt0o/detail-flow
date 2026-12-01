import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { Container, PhoneFrame, SectionIntro } from "./primitives"

/**
 * L138 — section Flow, juste après le haut de page. Textes de la fiche, tels quels.
 * Les téléphones montrent des aperçus HTML aux données inventées (ce ne sont pas des captures de l'application).
 */

type Row = readonly [title: string, detail: string]

const BENEFITS: readonly { title: string; text: string; screen: string; rows: readonly Row[] }[] = [
  {
    title: "Il s'adapte à vous",
    text: "Chaque matin, 1 à 3 actions choisies pour votre activité. Ce que vous acceptez ou refusez, Flow le retient : plus vous l'utilisez, plus il vise juste.",
    screen: "Point du jour",
    rows: [
      ["Relancer Julie", "Entretien à prévoir ce mois-ci"],
      ["Contacter un garage", "À quelques minutes de chez vous"],
      ["Publier vos photos", "Prestation d'hier"],
    ],
  },
  {
    title: "Il vous écoute",
    text: "Après chaque prestation, il vous demande comment ça s'est passé. Une remarque, un client difficile, une durée sous-estimée : il en tient compte pour la suite.",
    screen: "Après la prestation",
    rows: [
      ["Comment ça s'est passé ?", "Nettoyage intérieur · Thomas"],
      ["Votre remarque", "Plus long que prévu : poils d'animaux"],
    ],
  },
  {
    title: "Il vous trouve des clients pros",
    text: "Garages, concessions, loueurs autour de chez vous : Flow vous dit qui contacter et prépare le message. Vous n'avez plus qu'à l'envoyer.",
    screen: "Prospects",
    rows: [
      ["Garage des Tilleuls", "Message prêt à envoyer"],
      ["Concession du Parc", "À contacter cette semaine"],
      ["Location Horizon", "À contacter"],
    ],
  },
  {
    title: "Vos clients reviennent",
    text: "Entretien qui approche, beau temps annoncé : vos clients reçoivent un message de votre part au bon moment.",
    screen: "Relances",
    rows: [
      ["Entretien qui approche", "Message à Camille"],
      ["Beau temps annoncé", "Message à Nicolas"],
    ],
  },
  {
    title: "Votre Instagram ne dort plus",
    text: "Vos photos de prestations deviennent des publications prêtes à partir.",
    screen: "Instagram",
    rows: [
      ["Publication prête", "Avant et après : berline"],
      ["Légende", "Intérieur remis à neuf aujourd'hui."],
    ],
  },
]

export function FlowSection() {
  return (
    <section aria-labelledby="flow-title" className="overflow-hidden border-t border-border py-24 sm:py-32">
      <Container>
        <SectionIntro
          titleId="flow-title"
          eyebrow="Flow"
          title="Pendant que vous travaillez, Flow remplit votre agenda."
          lead="Votre assistant intégré à DetailFlow. Il apprend votre façon de travailler et vous dit chaque matin quoi faire pour gagner des clients."
          align="center"
        />
        <ul className="mt-14 flex flex-wrap justify-center gap-x-8 gap-y-14 xl:grid xl:grid-cols-5 xl:gap-x-4">
          {BENEFITS.map((b) => (
            <li key={b.title} className="flex w-full max-w-[300px] flex-col items-center gap-6">
              <div className="flex flex-col gap-2 text-center">
                <h3 className="text-lg font-semibold text-foreground">{b.title}</h3>
                <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{b.text}</p>
              </div>
              <Reveal className="mt-auto w-full">
                <PhoneFrame className="mx-auto w-full max-w-[260px]">
                  <div className="flex min-h-[260px] flex-col gap-2 px-3.5 pb-5">
                    <p className="text-[13px] font-bold">{b.screen}</p>
                    {b.rows.map(([title, detail]) => (
                      <div key={title} className="rounded-xl border border-border bg-card px-3 py-2.5">
                        <p className="text-[12px] font-semibold leading-snug">{title}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted-foreground">{detail}</p>
                      </div>
                    ))}
                  </div>
                </PhoneFrame>
              </Reveal>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-center text-xs text-muted-foreground">Aperçu illustratif</p>
        <div className="mt-12 flex justify-center">
          <Link
            href="/demarrer?plan=PRO"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-foreground px-6 py-3 text-center text-sm font-semibold text-background transition hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Essayer Flow 30 jours gratuitement
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </Container>
    </section>
  )
}
