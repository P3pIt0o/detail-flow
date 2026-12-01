import Link from "next/link"
import { ArrowRight, Bell, CloudRain, ImageIcon, Send, Users, type LucideIcon } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { cn } from "@/lib/utils"
import { Container, PhoneFrame, SectionIntro } from "./primitives"

/**
 * L140 — section « Flow s'occupe de tout » : 4 douleurs, 4 réponses.
 * Les téléphones montrent des aperçus HTML aux données inventées (libellés des vrais écrans, pas des captures).
 */

/**
 * L137 (prospection envoyée par Flow, nouveau créneau en cas de pluie) : passer à `true` quand il est en ligne.
 * Seuls les textes des blocs 1 et 3 changent.
 */
export const FLOW_L137_EN_LIGNE: boolean = false

type Row = readonly [title: string, detail: string]

type Block = {
  question: string
  answer: string
  icon: LucideIcon
  notification: string
  screen: string
  photo?: boolean
  rows: readonly Row[]
  actions?: readonly string[]
}

function blocks(l137: boolean): readonly Block[] {
  return [
    {
      question: "Vous ne trouvez pas de clients ?",
      answer: l137
        ? "Flow trouve les garages, concessions et loueurs autour de vous, et les contacte pour vous."
        : "Flow trouve les garages, concessions et loueurs autour de vous et prépare le message à envoyer.",
      icon: Users,
      notification: "2 prospects à contacter",
      screen: "Mes prospects Flow",
      rows: [
        ["Garage des Tilleuls", "Nouveau"],
        ["Concession du Parc", "Contacté"],
        ["Location Horizon", "Nouveau"],
      ],
    },
    {
      question: "Vous perdez du temps à relancer, vous êtes perdu dans vos prospects ?",
      answer:
        "Flow prépare vos relances clients et vous signale les prospects à relancer. Vous voyez tout au même endroit.",
      icon: Send,
      notification: "Relance prête pour Camille",
      screen: "Flow · relance",
      rows: [["Relancer Camille ?", "Céramique faite il y a 6 mois. Message avec votre lien de réservation."]],
      actions: ["Pas cette fois", "Envoyer"],
    },
    {
      question: "Il pleut demain ?",
      answer: l137
        ? "Pour vos rendez-vous chez le client, Flow a déjà prévenu vos clients et leur propose un autre créneau."
        : "Pour vos rendez-vous chez le client, Flow vous prévient et prépare le message pour les décaler.",
      icon: CloudRain,
      notification: "Pluie demain 9 h",
      screen: "Voici ce que je vous propose aujourd'hui.",
      // La question « autre créneau » du vrai détail reste coupée tant que L137 n'est pas en ligne.
      rows: [["Pluie forte prévue demain pour le rendez-vous de 09:00", "Thomas, chez le client."]],
      actions: ["Voir"],
    },
    {
      question: "Pas le temps de publier sur vos réseaux ?",
      answer: "Flow prépare la publication et rédige la description à votre place.",
      icon: Bell,
      notification: "Publication prête",
      screen: "C'est bon ?",
      photo: true,
      rows: [["Légende", "Intérieur remis à neuf aujourd'hui."]],
      actions: ["Publier ce soir à 18 h 30", "Publier maintenant"],
    },
  ]
}

export function FlowSection({ l137 = FLOW_L137_EN_LIGNE }: { l137?: boolean }) {
  return (
    <section aria-labelledby="flow-title" className="overflow-hidden border-t border-border py-24 sm:py-32">
      <Container>
        <SectionIntro titleId="flow-title" title="Flow s'occupe de tout" align="center" />
        <div className="mt-6">
          {blocks(l137).map((b, i) => {
            const reversed = i % 2 === 1
            return (
              <div
                key={b.question}
                className={cn(
                  "flex flex-col items-center gap-10 border-b border-border py-16 lg:min-h-[80vh] lg:flex-row lg:gap-20",
                  reversed && "lg:flex-row-reverse",
                )}
              >
                <div className="flex flex-col gap-5 text-center lg:flex-1 lg:text-left">
                  <h3 className="text-balance text-3xl font-semibold leading-[1.1] tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                    {b.question}
                  </h3>
                  <p className="text-pretty text-base leading-relaxed text-muted-foreground sm:text-xl">{b.answer}</p>
                </div>

                <div className="flex w-full flex-col items-center gap-4 rounded-[1.75rem] bg-muted px-4 py-8 lg:flex-1">
                  {/* Une seule animation : l'écran glisse, puis la notification apparaît au-dessus. */}
                  <Reveal direction="none" delay={0.45} className="w-full max-w-[260px]">
                    <p className="flex items-center gap-3 rounded-xl border border-l-4 border-border border-l-primary bg-card px-3.5 py-3 text-[13px] font-semibold text-foreground shadow-sm">
                      <b.icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      {b.notification}
                    </p>
                  </Reveal>
                  <Reveal direction={reversed ? "right" : "left"} className="w-full max-w-[260px]">
                    <PhoneFrame className="w-full">
                      <div className="flex min-h-[300px] flex-col gap-2 px-3.5 pb-5">
                        <p className="text-[13px] font-bold">{b.screen}</p>
                        {b.photo && (
                          <div className="flex h-32 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted text-[11px] text-muted-foreground">
                            <ImageIcon className="size-6" aria-hidden="true" />
                            Photo avant / après
                          </div>
                        )}
                        {b.rows.map(([title, detail]) => (
                          <div key={title} className="rounded-xl border border-border bg-card px-3 py-2.5">
                            <p className="text-[12px] font-semibold leading-snug">{title}</p>
                            <p className="mt-0.5 text-[10.5px] text-muted-foreground">{detail}</p>
                          </div>
                        ))}
                        {/* Publication (photo) : boutons empilés, principal en premier ; ailleurs en ligne, principal à droite. */}
                        {b.actions && (
                          <div className={cn("mt-1 flex gap-2", b.photo ? "flex-col text-center" : "justify-end")}>
                            {b.actions.map((a, j) => (
                              <span
                                key={a}
                                className={cn(
                                  "rounded-lg px-3 py-1.5 text-[11px] font-semibold",
                                  j === (b.photo ? 0 : b.actions!.length - 1)
                                    ? "bg-primary text-primary-foreground"
                                    : "border border-border text-muted-foreground",
                                )}
                              >
                                {a}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </PhoneFrame>
                  </Reveal>
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-6 text-center text-xs text-muted-foreground">Aperçu illustratif</p>
        <div className="mt-14 flex flex-col items-center gap-8 text-center">
          <p className="max-w-2xl text-balance text-3xl font-semibold leading-[1.1] tracking-tight text-foreground sm:text-4xl">
            Vous faites ce que vous aimez. Flow fait le reste.
          </p>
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
