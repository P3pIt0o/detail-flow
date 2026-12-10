import Link from "next/link"
import { ChevronRight, Navigation, Phone } from "lucide-react"
import type { Appointment, MainCard, TodayModel, WeekDay } from "@/lib/admin/today"
import { StatusBadge } from "@/components/admin/status-badge"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import { DaySummary, type DayRoute } from "./day-summary"
import { ToFinish } from "./to-finish"
import { SetupList } from "./setup-list"
import { CopyLinkRound } from "./copy-link-round"
import { ShareLink } from "./share-link"
import { FlowInviteCard } from "@/components/flow/invite-card"
import { getFlowPack } from "@/lib/flow/pack"

const heroClass = "rounded-2xl border border-primary/40 bg-primary/5 p-4 sm:p-5"

/** Rendez-vous du jour : le prochain en détail, les autres en liste. */
function NextAppointment({ a, others }: { a: Appointment; others: Appointment[] }) {
  return (
    <section aria-labelledby="next-title" className={heroClass}>
      <h2 id="next-title" className="text-sm font-semibold text-primary">
        Journée en cours · prochain
      </h2>
      <p className="mt-1 text-5xl font-bold tracking-tight text-foreground">{a.time}</p>
      <p className="mt-1 text-xl font-semibold text-foreground">{a.name}</p>
      <p className="text-sm text-muted-foreground">{[a.vehicle, a.services].filter(Boolean).join(" · ")}</p>
      {a.address ? <p className="mt-2 text-base text-foreground">{a.address}</p> : null}
      {a.atWorkshop ? <p className="mt-2 text-base text-foreground">À l&apos;atelier</p> : null}
      {a.status === "pending_deposit" ? (
        <div className="mt-2">
          <StatusBadge status={a.status} />
        </div>
      ) : null}

      {a.paidOnlineCents > 0 ? (
        <p className="mt-2 text-base font-semibold text-foreground">
          {a.paidInFull ? "Déjà payé en ligne" : `${formatPrice(a.paidOnlineCents)} déjà payés en ligne`}
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {a.mapsUrl ? (
          <a href={a.mapsUrl} target="_blank" rel="noopener noreferrer" className={cn(btnOutline, "sm:flex-1")}>
            <Navigation className="size-5" aria-hidden="true" />
            Itinéraire
          </a>
        ) : null}
        {a.phone ? (
          <a href={`tel:${a.phone.replace(/[^+\d]/g, "")}`} className={cn(btnOutline, "sm:flex-1", !a.mapsUrl && "col-span-2")}>
            <Phone className="size-5" aria-hidden="true" />
            Appeler
          </a>
        ) : null}
        {a.finishHref ? (
          <Link href={a.finishHref} className={cn(btnPrimary, "col-span-2 sm:flex-[2]")}>
            Fin de visite
          </Link>
        ) : (
          <Link href={a.href} className={cn(btnPrimary, "col-span-2 sm:flex-[2]")}>
            Voir la réservation
          </Link>
        )}
      </div>
      {others.length > 0 ? (
        <div className="mt-3 border-t border-border">
          <Timeline list={others} />
        </div>
      ) : null}
    </section>
  )
}

function Timeline({ list }: { list: Appointment[] }) {
  return (
      <ul className="flex flex-col divide-y divide-border">
        {list.map((a) => (
          <li key={a.id}>
            <Link href={a.href} className="flex min-h-14 items-center gap-3 py-2 hover:text-primary">
              <span className="w-14 shrink-0 text-base font-semibold tabular-nums text-foreground">{a.time}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base text-foreground">{a.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {[a.services, a.vehicle, a.atWorkshop ? "à l'atelier" : a.address].filter(Boolean).join(" · ")}
                </span>
              </span>
              {a.status !== "confirmed" ? <StatusBadge status={a.status} /> : null}
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
  )
}

/** Plus de rendez-vous aujourd'hui : le prochain, sinon une seule action. */
function Upcoming({ model }: { model: TodayModel }) {
  const { upcoming, suggestion: s, shareUrl } = model
  return (
    <section aria-labelledby="next-title" className={heroClass}>
      <h2 id="next-title" className="text-sm font-semibold text-primary">
        Prochain rendez-vous
      </h2>
      {upcoming ? (
        <>
          <p className="mt-1 text-xl font-semibold text-foreground">{upcoming.when}</p>
          <p className="text-sm text-muted-foreground">{upcoming.detail}</p>
          <Link href={upcoming.href} className={cn(btnPrimary, "mt-3 w-full sm:w-auto")}>
            Voir la réservation
          </Link>
        </>
      ) : (
        <>
          <p className="mt-1 text-xl font-semibold text-foreground">Aucun rendez-vous à venir</p>
          {s?.kind === "share" ? (
            <div className="mt-3">
              <p className="mb-1 text-base font-semibold text-foreground">Partager mon lien de réservation</p>
              <ShareLink url={shareUrl} />
            </div>
          ) : s?.kind === "site" ? (
            <a href={s.href} target="_blank" rel="noopener noreferrer" className={cn(btnPrimary, "mt-3 w-full sm:w-auto")}>
              Voir mon site
            </a>
          ) : null}
        </>
      )}
    </section>
  )
}

function Week({ days }: { days: WeekDay[] }) {
  return (
    <section aria-labelledby="week-title">
      <h2 id="week-title" className="sr-only">
        Votre semaine
      </h2>
      <ul className="grid grid-cols-7 gap-0.5 sm:gap-1">
        {days.map((d, i) => (
          <li key={d.date} className="min-w-0">
            <Link
              href={d.href}
              aria-label={d.label}
              className={cn(
                "flex h-full min-h-16 flex-col items-center rounded-lg border py-1 text-sm text-muted-foreground hover:border-primary",
                i === 0 ? "border-primary" : "border-border",
              )}
            >
              <span>{d.weekday}</span>
              <span className="text-base font-semibold text-foreground">{d.day}</span>
              <span className="flex max-w-full flex-wrap justify-center gap-0.5 px-0.5" aria-hidden="true">
                {Array.from({ length: d.count }, (_, n) => (
                  <span key={n} className="size-1.5 rounded-full bg-primary" />
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** L'action qui rapporte le plus ; discrète quand `quiet`. */
function MainAction({ card, quiet }: { card: MainCard; quiet: boolean }) {
  return (
    <section aria-labelledby="main-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="main-title" className="text-sm font-semibold text-primary">
        À faire maintenant
      </h2>
      <p className="mt-1 text-lg font-semibold text-foreground text-balance">{card.title}</p>
      {card.detail ? <p className="text-sm text-muted-foreground">{card.detail}</p> : null}
      <Link href={card.href} className={cn(quiet ? btnOutline : btnPrimary, "mt-3 w-full sm:w-auto")}>
        {card.action}
      </Link>
    </section>
  )
}

/** Ordre sur téléphone (classes écrites en entier pour Tailwind). */
const ORDER: Record<number, string> = {
  1: "max-lg:order-1",
  2: "max-lg:order-2",
  3: "max-lg:order-3",
  4: "max-lg:order-4",
  5: "max-lg:order-5",
  6: "max-lg:order-6",
  7: "max-lg:order-7",
  8: "max-lg:order-8",
  9: "max-lg:order-9",
  10: "max-lg:order-10",
  11: "max-lg:order-11",
  12: "max-lg:order-12",
}

/** Bloc de l'écran à sa place sur téléphone ; absent s'il est vide. */
function Slot({ at, className, children }: { at: number; className?: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === false) return null
  // `empty:hidden` : un bloc serveur qui ne rend rien (ex. point du jour vide) ne laisse pas d'espace.
  return <div className={cn("min-w-0 empty:hidden", ORDER[at], className)}>{children}</div>
}

/** L105 : partage de la tournée, visites à terminer, frais (colonne de droite sur ordinateur). */
function TourAside({
  share,
  fees,
  toFinish,
}: {
  share: React.ReactNode
  fees: React.ReactNode
  toFinish: TodayModel["toFinish"]
}) {
  return (
    <>
      <Slot at={4}>{share}</Slot>
      <Slot at={5}>{toFinish ? <ToFinish data={toFinish} /> : null}</Slot>
      <Slot at={6}>{fees}</Slot>
    </>
  )
}

export function TodayScreen({
  model,
  firstName,
  statsHref,
  flow = null,
  dayBrief,
  automationBrief = null,
  coachCard = null,
  route = null,
  tourMap = null,
  tourShare = null,
  tourFees = null,
  flowPlan = null,
  tipCard = null,
}: {
  /** L155 : « Astuce de la semaine » (une par semaine), rendue côté serveur ; null = masquée. */
  tipCard?: React.ReactNode
  model: TodayModel
  firstName: string | null
  tenant: string | null
  statsHref: string
  /** L105 : km et temps de la tournée du jour (detailers qui se déplacent) ; null = masqué. */
  route?: DayRoute | null
  /** L105 : carte, partage et frais de la tournée, rendus côté serveur ; null = masqués. */
  tourMap?: React.ReactNode
  tourShare?: React.ReactNode
  tourFees?: React.ReactNode
  /** L128 : encart d'activation de Flow, ou lien discret vers ses réglages. */
  flow?: { invite: boolean; callTime: string; voice: boolean; href: string } | null
  /** L131 : point du jour Flow (tournée, produits), rendu après la carte principale. */
  dayBrief?: React.ReactNode
  /** L130 : bloc Flow (météo, relances, offre de saison), rendu côté serveur ; null = masqué. */
  automationBrief?: React.ReactNode
  /** L110 : conseil du jour, sous « À faire maintenant » ; null = masqué. */
  coachCard?: React.ReactNode
  /** L125 : bloc Flow (phrase + prochaine action du plan de la semaine), rendu côté serveur ; null = masqué. */
  flowPlan?: React.ReactNode
}) {
  const { setup, day, week, main, todo, figures, traffic, shareUrl } = model
  const hasAside =
    todo.length > 0 || figures !== null || traffic !== null || model.toFinish !== null || Boolean(tourShare) || Boolean(tourFees)
  return (
    <>
      {/* `data-today-home` : le shell masque « Copier mon lien » sur mobile pour cet écran. */}
      <div data-today-home className={cn("mx-auto", hasAside ? "max-w-5xl" : "max-w-2xl")}>
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-foreground text-balance">
              {firstName ? `Bonjour ${firstName}` : "Bonjour"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{model.dateLabel}</p>
          </div>
          <div className="flex shrink-0 items-start gap-3">
            {model.dayTotalCents !== null ? (
              <div className="text-right">
                <p className="text-2xl font-bold tabular-nums text-foreground">{formatPrice(model.dayTotalCents)}</p>
                <p className="text-sm text-muted-foreground">prévus aujourd&apos;hui</p>
              </div>
            ) : null}
            {model.hideShare ? null : <CopyLinkRound url={shareUrl} />}
          </div>
        </header>

        {/* L105 : sur téléphone, les deux colonnes se fondent (`max-lg:contents`) et `order`
            reprend l'ordre de l'aperçu ; sur ordinateur, tournée partagée, visites à terminer
            et frais passent dans la colonne de droite. */}
        <div className={cn("mt-5 grid grid-cols-1 gap-7", hasAside && "lg:grid-cols-[1.4fr_1fr] lg:items-start lg:gap-9")}>
          <div className="flex min-w-0 flex-col gap-7 max-lg:contents">
            <Slot at={1}>
              {day?.next ? (
                <NextAppointment a={day.next} others={day.list.filter((a) => a.id !== day.next?.id)} />
              ) : week ? (
                <Upcoming model={model} />
              ) : null}
            </Slot>
            <Slot at={1}>
              {day && !day.next ? (
                <section aria-labelledby="day-title">
                  <h2 id="day-title" className="text-base font-semibold text-foreground">
                    Journée terminée
                  </h2>
                  <Timeline list={day.list} />
                </section>
              ) : null}
            </Slot>
            <Slot at={1}>{tipCard}</Slot>
            <Slot at={1}>{flowPlan}</Slot>
            {/* L132 : « Réglages Flow » seulement sous le bloc Flow affiché, jamais seul. */}
            <Slot at={1} className="-mt-4">
              {flow && !flow.invite && flowPlan ? (
                <Link href={flow.href} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
                  {getFlowPack().calls.invite.settingsLink}
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Link>
              ) : null}
            </Slot>
            <Slot at={2}>
              {day && model.dayTotalCents !== null ? (
                <DaySummary vehicleCount={model.vehicleCount} dayTotalCents={model.dayTotalCents} route={route} />
              ) : null}
            </Slot>
            <Slot at={3}>{tourMap}</Slot>
            <Slot at={7}>{week ? <Week days={week} /> : null}</Slot>
            <Slot at={8}>{setup ? <SetupList steps={setup.steps} doneCount={setup.doneCount} shareUrl={shareUrl} /> : null}</Slot>
            <Slot at={9}>{main ? <MainAction card={main} quiet={Boolean(day?.next) || main.key === "relaunch"} /> : null}</Slot>
            <Slot at={9}>{coachCard}</Slot>
            <Slot at={10}>{automationBrief}</Slot>
            <Slot at={11}>{flow?.invite ? <FlowInviteCard callTime={flow.callTime} voice={flow.voice} /> : null}</Slot>
            <Slot at={12}>{dayBrief}</Slot>
          </div>

          {hasAside ? (
            <div className="flex min-w-0 flex-col gap-7 max-lg:contents">
              <TourAside share={tourShare} fees={tourFees} toFinish={model.toFinish} />
              {todo.length > 0 ? (
                <section aria-labelledby="todo-title" className="max-lg:order-13">
                  <h2 id="todo-title" className="text-base font-semibold text-foreground">
                    À traiter
                  </h2>
                  <ul className="flex flex-col divide-y divide-border">
                    {todo.map((item) => (
                      <li key={item.key}>
                        <Link href={item.href} className="flex min-h-14 items-center justify-between gap-3 py-2 hover:text-primary">
                          <span className="min-w-0">
                            <span className="block text-base text-foreground">{item.label}</span>
                            {item.detail ? <span className="block text-sm text-muted-foreground">{item.detail}</span> : null}
                          </span>
                          <span className="flex shrink-0 items-center text-sm font-semibold text-primary">
                            {item.action}
                            <ChevronRight className="size-4" aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {figures || traffic !== null ? (
                <section aria-label="Vos chiffres" className="border-t border-border pt-4 max-lg:order-14">
                  {figures ? (
                    <dl className={cn("grid gap-3", figures.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
                      {figures.map((f) => (
                        <div key={f.label} className="flex min-w-0 flex-col" title={f.hint}>
                          <dt className="order-2 text-sm text-muted-foreground">{f.caption}</dt>
                          <dd className="order-1 text-xl font-bold tabular-nums text-foreground">{f.value}</dd>
                          <dd className="order-3 text-sm text-muted-foreground">{f.previous}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <Link href={statsHref} className="mt-1 flex min-h-11 flex-wrap items-center gap-1 text-sm text-muted-foreground">
                    {traffic !== null ? `${traffic} · ` : ""}
                    <span className="font-semibold text-primary">Statistiques</span>
                    <ChevronRight className="size-4 text-primary" aria-hidden="true" />
                  </Link>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
