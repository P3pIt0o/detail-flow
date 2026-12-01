import Link from "next/link"
import { ArrowRight, Check, ChevronDown, Clock, Gift, Minus } from "lucide-react"
import {
  COMMERCIAL_PLANS,
  COMMISSION_DISPLAY,
  CUSTOM_PLATFORM_OFFER,
  CUSTOM_SITE_OFFER,
  LAUNCH_PRICE_COPY,
  LAUNCH_PRICE_ENDS_AT,
  LEGACY_COMMERCIAL_PLANS,
  PLAN_JOURNEY,
  PRICING_COPY,
  SINGLE_OFFER_PRICING_COPY,
  formatPriceCents,
  getCommercialPlansAt,
  isLaunchPeriod,
  type CommercialPlan,
} from "@/lib/pricing/plans"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { isAllInYearlyConfigured } from "@/lib/billing/config"
import { OfferCountdown } from "./offer-clock"
import { StaggerGroup, StaggerItem } from "@/components/ui/reveal"
import { cn } from "@/lib/utils"
import { Container, DetailFlowMark, SectionIntro } from "./primitives"
import { COMPARE_CATEGORIES, COMPARE_COLUMNS, getPlanFeatureGroups, getPlanUpcomingFeatures } from "./pricing-data"
import { LifetimeOffer } from "./lifetime-offer"

/**
 * Tarifs alimentés par la SOURCE UNIQUE `lib/pricing/plans.ts`.
 * L112 : deux offres (Essentiel, DetailFlow). L'encart Lifetime et le parcours en 4 étapes ne reviennent
 * qu'avec les anciennes formules (`OFFRE_UNIQUE` à faux).
 * Une offre `coming_soon` n'a JAMAIS de lien vers /demarrer (bouton désactivé).
 * Server Component, 0 JS : comparateur en <details> natif, bascule Mensuel / Annuel en radios + CSS (:has).
 */

const UPCOMING_FOOTNOTE = OFFRE_UNIQUE
  ? "Les fonctions marquées « arrive bientôt » seront ajoutées à DetailFlow sans supplément."
  : "Certaines fonctionnalités des offres payantes arrivent progressivement."
const SOON_CELL_LABEL = OFFRE_UNIQUE ? SINGLE_OFFER_PRICING_COPY.upcomingTag : PRICING_COPY.comingSoonLabel
const PAID_COMMISSION_PREFIX = OFFRE_UNIQUE
  ? "Avec DetailFlow"
  : `${LEGACY_COMMERCIAL_PLANS[1].name}, ${LEGACY_COMMERCIAL_PLANS[2].name} et ${LEGACY_COMMERCIAL_PLANS[3].name}`
// Écrites en toutes lettres (Tailwind ne lit pas les gabarits) : 2 colonnes d'offres, ou 4 avec les anciennes.
const COMPARE_GRID = OFFRE_UNIQUE
  ? "grid-cols-[minmax(0,1fr)_repeat(2,minmax(2.5rem,1fr))] sm:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]"
  : "grid-cols-[minmax(0,1fr)_repeat(4,minmax(2.5rem,1fr))] sm:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]"

/** Ids des radios de la bascule (le prix annuel s'affiche quand `BILLING_YEAR_ID` est coché). */
const BILLING_MONTH_ID = "df-billing-month"
const BILLING_YEAR_ID = "df-billing-year"

function PlanCta({ plan, emphasis }: { plan: CommercialPlan; emphasis: boolean }) {
  const base =
    "mt-7 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition"
  if (plan.availability === "coming_soon" || !plan.cta.href) {
    return (
      <button
        type="button"
        disabled
        aria-disabled="true"
        className={cn(base, "cursor-not-allowed bg-muted text-muted-foreground")}
      >
        <Clock className="size-4" aria-hidden="true" />
        {plan.cta.label}
      </button>
    )
  }
  return (
    <Link
      href={plan.cta.href}
      className={cn(
        base,
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        emphasis
          ? "bg-foreground text-background hover:-translate-y-px"
          : "border border-border bg-card text-foreground hover:border-foreground/30",
      )}
    >
      {plan.cta.label}
      <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  )
}

/** Titre de la section « Prochainement » : fonctions annoncées, jamais cochées (horloge, texte grisé). */
function UpcomingHeading() {
  return (
    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Prochainement</p>
  )
}

function UpcomingItem({ label, description }: { label: string; description?: string }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-muted-foreground">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="leading-snug">
          {label}
          {OFFRE_UNIQUE ? (
            <span className="ml-1.5 inline-block rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium">
              {SINGLE_OFFER_PRICING_COPY.upcomingTag}
            </span>
          ) : null}
        </p>
        {description ? <p className="mt-0.5 text-pretty text-xs leading-relaxed">{description}</p> : null}
      </div>
    </li>
  )
}

/** Prix mensuel ; prix annuel en plus quand la bascule existe (affiché si le radio « Annuel » est coché). */
function PlanPrice({ plan, showYearly }: { plan: CommercialPlan; showYearly: boolean }) {
  const yearly = showYearly ? plan.yearly : undefined
  const monthly = (
    <>
      <span className="text-4xl font-semibold tracking-tight text-foreground">{plan.price}</span>
      <span className="text-sm text-muted-foreground">{plan.period}</span>
    </>
  )
  if (!yearly) return <p className="mt-5 flex items-baseline gap-1.5">{monthly}</p>
  return (
    <p className="mt-5">
      {/* Classes écrites en toutes lettres (Tailwind ne lit pas les gabarits) : id = BILLING_YEAR_ID. */}
      <span data-price="month" className="flex items-baseline gap-1.5 group-has-[#df-billing-year:checked]/billing:hidden">
        {monthly}
      </span>
      <span data-price="year" className="hidden items-baseline gap-1.5 group-has-[#df-billing-year:checked]/billing:flex">
        <span className="text-4xl font-semibold tracking-tight text-foreground">{yearly.price}</span>
        <span className="text-sm text-muted-foreground">
          {yearly.period} · {yearly.note}
        </span>
      </span>
    </p>
  )
}

export function PlanCard({
  plan,
  showYearly = false,
  launchNowMs,
}: {
  plan: CommercialPlan
  showYearly?: boolean
  /** L138 — heure du serveur pendant le lancement : affiche le minuteur sur l'offre payante. */
  launchNowMs?: number
}) {
  const available = plan.availability === "self_serve"
  const featured = plan.highlighted
  return (
    <div
      className={cn(
        "relative flex h-full flex-col rounded-3xl border bg-card p-6",
        featured
          ? "border-primary/40 shadow-[0_30px_80px_-40px_oklch(0.55_0.16_255/0.5)]"
          : available
            ? "border-foreground/20"
            : "border-border",
      )}
    >
      {plan.badge ? (
        <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground shadow-sm">
          {plan.badge}
        </span>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
        {available ? (
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
            Disponible
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            {PRICING_COPY.comingSoonLabel}
          </span>
        )}
      </div>

      <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>

      <PlanPrice plan={plan} showYearly={showYearly} />

      {launchNowMs !== undefined && plan.monthlyPriceCents > 0 ? (
        <OfferCountdown endsAtMs={LAUNCH_PRICE_ENDS_AT.getTime()} nowMs={launchNowMs} className="mt-3">
          <p className="text-sm font-medium text-foreground">{LAUNCH_PRICE_COPY.guarantee}</p>
          <p className="text-xs text-muted-foreground">{LAUNCH_PRICE_COPY.next}</p>
        </OfferCountdown>
      ) : null}

      {plan.trial ? (
        <span className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
          <Gift className="size-3.5" aria-hidden="true" />
          {plan.trial}
        </span>
      ) : null}

      <p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground">{plan.description}</p>

      {plan.highlights.length > 0 ? (
        <ul className="mt-6 flex flex-col gap-2.5 border-t border-border pt-6">
          {plan.highlights.map((h) => (
            <li key={h} className="flex items-start gap-2.5 text-sm text-foreground">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              {h}
            </li>
          ))}
        </ul>
      ) : null}

      {plan.upcomingFeatures.length > 0 ? (
        <div
          className={cn(
            "flex flex-col gap-2.5",
            plan.highlights.length > 0 ? "mt-5" : "mt-6 border-t border-border pt-6",
          )}
        >
          {OFFRE_UNIQUE ? null : <UpcomingHeading />}
          <ul className="flex flex-col gap-2.5">
            {plan.upcomingFeatures.map((label) => (
              <UpcomingItem key={label} label={label} />
            ))}
          </ul>
          {plan.upcomingNote ? (
            <p className="text-pretty text-xs leading-relaxed text-muted-foreground">{plan.upcomingNote}</p>
          ) : null}
        </div>
      ) : null}

      <PlanFeatureDetails plan={plan} />

      <div className="mt-auto">
        <PlanCta plan={plan} emphasis={!!featured} />
        {plan.contactNote ? (
          <p className="mt-3 text-center text-xs text-muted-foreground">
            {plan.contactNote.label}{" "}
            <a href={plan.contactNote.href} className="font-medium text-foreground underline underline-offset-2">
              {plan.contactNote.cta}
            </a>
          </p>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Volet repliable « Voir toutes les fonctionnalités » — <details> natif (0 JS).
 * Contenu DÉRIVÉ de COMPARE_CATEGORIES via getPlanFeatureGroups (aucune seconde matrice).
 */
function PlanFeatureDetails({ plan }: { plan: CommercialPlan }) {
  const groups = getPlanFeatureGroups(plan.id)
  const upcoming = getPlanUpcomingFeatures(plan.id)
  return (
    <details className="group mt-5 border-t border-border pt-1">
      <summary className="-mx-2 flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        Voir toutes les fonctionnalités
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="flex flex-col gap-5 pb-1 pt-3">
        <p className="text-xs font-semibold text-muted-foreground">Fonctionnalités incluses</p>
        {groups.map((group) => (
          <div key={group.name}>
            <p className="text-xs font-bold uppercase tracking-wide text-primary">{group.name}</p>
            <ul className="mt-2 flex flex-col gap-3">
              {group.items.map((item) => (
                <li key={item.label} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold leading-snug text-foreground">
                      {item.label}
                      {item.note ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                          {item.note}
                        </span>
                      ) : null}
                    </p>
                    {item.description ? (
                      <p className="mt-0.5 text-pretty text-xs leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {upcoming.length > 0 ? (
          <div className="flex flex-col gap-3">
            <UpcomingHeading />
            <ul className="flex flex-col gap-3">
              {upcoming.map((item) => (
                <UpcomingItem key={item.label} label={item.label} description={item.description} />
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  )
}

/**
 * Encart « site internet sur mesure » — proche des cards tarifaires, il ouvre
 * le questionnaire de diagnostic gratuit (/diagnostic). Distinct du bloc
 * `CustomPlatform` (plateforme logicielle dédiée) : ici c'est un SITE vitrine
 * pensé pour la visibilité locale, en écho au cas client Spirit ACS.
 */
function CustomSiteCta() {
  const bullets = [
    "Site sur mesure",
    "Réservation intégrée",
    "SEO / référencement local",
    "Demandes de devis",
    "Paiements & acomptes",
    "Domaine personnalisé (sur demande)",
  ]
  return (
    <div className="mt-6 overflow-hidden rounded-3xl border border-primary/30 bg-primary/[0.04] p-7 sm:p-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-center lg:gap-10">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-card px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-primary">
            Site internet
          </span>
          <h3 className="mt-4 text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Vous voulez votre propre site sur mesure ?
          </h3>
          <p className="mt-3 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
            Nous concevons un site pensé pour votre activité, votre image et votre visibilité locale — comme celui de
            Spirit ACS.
          </p>

          <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
            {bullets.map((b) => (
              <li key={b} className="flex items-start gap-2.5 text-sm text-foreground">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {b}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-6 lg:items-stretch">
          <p className="flex items-baseline gap-2">
            <span className="text-sm text-muted-foreground">À partir de</span>
            <span className="text-3xl font-semibold tracking-tight text-foreground">
              {formatPriceCents(CUSTOM_SITE_OFFER.fromPriceCents)}
            </span>
          </p>
          <p className="-mt-1 text-xs text-muted-foreground">Sur devis, selon les besoins et fonctionnalités.</p>
          <Link
            href="/diagnostic"
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 text-sm font-semibold text-background transition hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Obtenir mon diagnostic gratuit
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <p className="text-xs leading-relaxed text-muted-foreground">
            2 min · Devis personnalisé sous 24 h · Première version sous 7 jours.
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * Bascule Mensuel / Annuel sans JavaScript : deux radios (mensuel coché au chargement) ; les prix des cartes
 * réagissent via `group-has-[#df-billing-year:checked]/billing`. Rendue seulement si le Price annuel existe.
 */
function BillingToggle() {
  const base =
    "cursor-pointer px-4 py-2 text-sm font-semibold transition focus-visible:outline-none border border-border bg-card text-foreground"
  return (
    <div className="mt-8 flex justify-center" role="radiogroup" aria-label="Périodicité">
      <input type="radio" name="df-billing" id={BILLING_MONTH_ID} defaultChecked className="peer/month sr-only" />
      <input type="radio" name="df-billing" id={BILLING_YEAR_ID} className="peer/year sr-only" />
      <label
        htmlFor={BILLING_MONTH_ID}
        className={cn(
          base,
          "rounded-l-full peer-checked/month:bg-foreground peer-checked/month:text-background peer-focus-visible/month:ring-2 peer-focus-visible/month:ring-ring",
        )}
      >
        {SINGLE_OFFER_PRICING_COPY.monthlyLabel}
      </label>
      <label
        htmlFor={BILLING_YEAR_ID}
        className={cn(
          base,
          "-ml-px rounded-r-full peer-checked/year:bg-foreground peer-checked/year:text-background peer-focus-visible/year:ring-2 peer-focus-visible/year:ring-ring",
        )}
      >
        {SINGLE_OFFER_PRICING_COPY.yearlyLabel}
      </label>
    </div>
  )
}

/** « DetailFlow grandit avec vous » — anciennes formules seulement. */
function GrowthJourney() {
  return (
    <div className="mt-4 rounded-3xl border border-border bg-card p-6 sm:p-8">
      <h3 className="text-pretty text-lg font-semibold text-foreground">DetailFlow grandit avec votre activité.</h3>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Une trajectoire claire, de vos premières réservations au pilotage d'un centre.
      </p>
      <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PLAN_JOURNEY.map((step) => (
          <li key={step.planId} className="rounded-2xl border border-border bg-background p-4">
            <p className="text-sm font-semibold text-foreground">{step.name}</p>
            <p className="mt-1.5 text-[13px] font-semibold text-primary">{step.verb}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.audience}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Comparateur mobile (< sm) : un accordéon par offre, dérivé de getPlanFeatureGroups. */
function MobileFeatureCompare() {
  return (
    <div className="flex flex-col gap-3 border-t border-border p-4 sm:hidden">
      {COMPARE_COLUMNS.map((col) => {
        const comingSoon = COMMERCIAL_PLANS.find((p) => p.id === col.id)?.availability === "coming_soon"
        const upcoming = getPlanUpcomingFeatures(col.id)
        return (
          <details key={col.id} className="group/plan rounded-2xl border border-border bg-background">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{col.name}</span>
                {comingSoon ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <Clock className="size-3" aria-hidden="true" />
                    {PRICING_COPY.comingSoonLabel}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open/plan:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="flex flex-col gap-4 border-t border-border px-4 pb-4 pt-3">
              {getPlanFeatureGroups(col.id).map((group) => (
                <div key={group.name}>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-primary">{group.name}</p>
                  <ul className="mt-1.5 flex flex-col">
                    {group.items.map((item) => (
                      <li
                        key={item.label}
                        className="flex items-start gap-2 border-t border-border/60 py-2 text-sm leading-relaxed first:border-t-0"
                      >
                        <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-pretty text-foreground">
                          {item.label}
                          {item.note ? (
                            <span className="ml-1.5 inline-block rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                              {item.note}
                            </span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {upcoming.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <UpcomingHeading />
                  <ul className="flex flex-col gap-2">
                    {upcoming.map((item) => (
                      <UpcomingItem key={item.label} label={item.label} />
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </details>
        )
      })}
      <p className="text-xs leading-relaxed text-muted-foreground">{UPCOMING_FOOTNOTE}</p>
    </div>
  )
}

/** Comparateur repliable, organisé par catégories — <details> natif. */
export function FeatureCompare() {
  return (
    <details className="group mt-4 overflow-hidden rounded-3xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-6 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        {PRICING_COPY.compareLabel}
        <ChevronDown
          className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <MobileFeatureCompare />

      <div className="hidden border-t border-border px-4 pb-6 pt-2 sm:block sm:px-6">
        {/* En-tête de colonnes, sticky pour rester lisible en défilant */}
        <div className={cn("sticky top-16 z-10 -mx-4 grid gap-x-1 border-b border-border bg-card/95 px-4 py-3 text-[11px] font-semibold text-muted-foreground backdrop-blur sm:mx-0 sm:px-0 sm:text-xs", COMPARE_GRID)}>
          <span className="sr-only sm:not-sr-only">Fonctionnalité</span>
          {COMPARE_COLUMNS.map((c) => (
            <span key={c.id} className="text-center text-foreground">
              {c.name}
            </span>
          ))}
        </div>

        {COMPARE_CATEGORIES.map((cat) => (
          <div key={cat.name} className="mt-4">
            <p className="px-1 text-[11px] font-bold uppercase tracking-wide text-primary">{cat.name}</p>
            <div className="mt-1.5">
              {cat.rows.map((row) => (
                <div
                  key={row.label}
                  className={cn("grid items-center gap-x-1 border-t border-border/60 py-2.5 text-sm", COMPARE_GRID)}
                >
                  <span className="pr-2 text-pretty text-[13px] leading-snug text-foreground">{row.label}</span>
                  {COMPARE_COLUMNS.map((c) => (
                    <span key={c.id} className="flex items-center justify-center">
                      {row.values[c.id] === "soon" ? (
                        <>
                          <span
                            data-cell="soon"
                            className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-center text-[11px] font-medium leading-tight text-muted-foreground"
                          >
                            <Clock className="size-3 shrink-0" aria-hidden="true" />
                            {SOON_CELL_LABEL}
                          </span>
                          <span className="sr-only"> dans {c.name}</span>
                        </>
                      ) : row.values[c.id] ? (
                        <>
                          <Check className="size-4 text-primary" aria-hidden="true" />
                          <span className="sr-only">Inclus dans {c.name}</span>
                        </>
                      ) : (
                        <>
                          <Minus className="size-4 text-muted-foreground/40" aria-hidden="true" />
                          <span className="sr-only">Non inclus dans {c.name}</span>
                        </>
                      )}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}

        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">{UPCOMING_FOOTNOTE}</p>
      </div>
    </details>
  )
}

/** Prestation sur mesure — bloc premium sombre (rupture visuelle assumée). */
function CustomPlatform() {
  const o = CUSTOM_PLATFORM_OFFER
  return (
    <div className="df-product mt-6 overflow-hidden rounded-3xl border border-border bg-background text-foreground shadow-[0_50px_120px_-50px_oklch(0.2_0.06_260/0.7)]">
      <div className="grid gap-8 p-7 sm:p-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-center lg:gap-10">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-primary">
            {o.eyebrow}
          </span>
          <h3 className="mt-4 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">{o.title}</h3>
          <p className="mt-3 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground">{o.description}</p>

          <p className="mt-6 text-balance text-lg font-medium leading-snug text-foreground sm:text-xl">
            {o.argument}
          </p>

          <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
            {o.bullets.map((b) => (
              <li key={b} className="flex items-start gap-2.5 text-sm text-foreground/90">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {b}
              </li>
            ))}
          </ul>

          <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-center">
            <p className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tracking-tight sm:text-3xl">{o.price}</span>
            </p>
            <Link
              href={o.cta.href}
              className="inline-flex h-11 w-fit items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {o.cta.label}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <p className="mt-5 text-sm font-medium text-foreground">{o.ownership}</p>
          <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-muted-foreground">{o.ownershipNote}</p>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{o.priceNote}</p>
        </div>

        {/* Aperçu abstrait d'une plateforme dédiée, dans l'identité DetailFlow */}
        <div className="hidden lg:block" aria-hidden="true">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-[0_30px_70px_-40px_oklch(0.2_0.06_260/0.8)]">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <DetailFlowMark className="size-5" />
              <span className="text-xs font-semibold text-foreground">Votre plateforme</span>
              <span className="ml-auto text-[10px] font-medium text-muted-foreground">votre-marque.fr</span>
            </div>
            <div className="mt-3 flex gap-3">
              <div className="flex w-14 shrink-0 flex-col gap-2">
                <span className="h-2 rounded-full bg-primary/50" />
                <span className="h-2 rounded-full bg-muted" />
                <span className="h-2 rounded-full bg-muted" />
                <span className="h-2 rounded-full bg-muted" />
              </div>
              <div className="flex-1">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-border bg-background p-2.5">
                    <span className="block h-1.5 w-8 rounded-full bg-muted" />
                    <span className="mt-2 block h-3 w-12 rounded bg-primary/40" />
                  </div>
                  <div className="rounded-lg border border-border bg-background p-2.5">
                    <span className="block h-1.5 w-8 rounded-full bg-muted" />
                    <span className="mt-2 block h-3 w-10 rounded bg-foreground/30" />
                  </div>
                </div>
                <div className="mt-2 rounded-lg border border-border bg-background p-2.5">
                  <span className="block h-1.5 w-16 rounded-full bg-muted" />
                  <div className="mt-2 flex items-end gap-1.5">
                    <span className="h-6 w-3 rounded-sm bg-primary/30" />
                    <span className="h-9 w-3 rounded-sm bg-primary/50" />
                    <span className="h-5 w-3 rounded-sm bg-primary/25" />
                    <span className="h-11 w-3 rounded-sm bg-primary/60" />
                    <span className="h-7 w-3 rounded-sm bg-primary/40" />
                    <span className="h-10 w-3 rounded-sm bg-primary/55" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Pricing() {
  // L138 : prix et minuteur selon l'heure du serveur (page revalidée : app/marketing/layout.tsx).
  const now = new Date()
  const launch = isLaunchPeriod(now)
  const launchNowMs = OFFRE_UNIQUE && launch ? now.getTime() : undefined
  // Bascule annuelle seulement si le Price annuel du tarif en cours est configuré (sinon prix mensuel seul).
  const showYearly = OFFRE_UNIQUE && isAllInYearlyConfigured(process.env, launch)
  return (
    <section
      id="tarifs"
      aria-labelledby="pricing-title"
      className="scroll-mt-24 border-t border-border bg-muted/40 py-24 sm:py-32"
    >
      <Container className="group/billing">
        <SectionIntro
          titleId="pricing-title"
          eyebrow={PRICING_COPY.eyebrow}
          title={PRICING_COPY.title}
          lead={PRICING_COPY.lead}
          align="center"
        />

        {/* Message fort : premier mois offert */}
        <div className="mx-auto mt-8 flex max-w-2xl flex-col items-center gap-1.5 rounded-2xl border border-primary/25 bg-primary/5 px-5 py-4 text-center">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Gift className="size-4 text-primary" aria-hidden="true" />
            {PRICING_COPY.trialHeadline}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">{PRICING_COPY.trialSub}</p>
        </div>

        {launchNowMs !== undefined ? (
          <OfferCountdown
            endsAtMs={LAUNCH_PRICE_ENDS_AT.getTime()}
            nowMs={launchNowMs}
            label={LAUNCH_PRICE_COPY.countdownLabel}
            className="mt-6 items-center text-center"
          />
        ) : null}

        {showYearly ? <BillingToggle /> : null}

        <StaggerGroup
          className={cn("mx-auto mt-8 grid gap-4 sm:grid-cols-2", OFFRE_UNIQUE ? "max-w-4xl" : "lg:grid-cols-4")}
        >
          {getCommercialPlansAt(now).map((plan) => (
            <StaggerItem key={plan.id} className="h-full">
              <PlanCard plan={plan} showYearly={showYearly} launchNowMs={launchNowMs} />
            </StaggerItem>
          ))}
        </StaggerGroup>

        <p className="mx-auto mt-6 max-w-2xl text-pretty text-center text-sm leading-relaxed text-muted-foreground">
          {
            `Avec Essentiel, une commission DetailFlow s'applique uniquement lorsque vous encaissez en ligne, plafonnée chaque mois. ${PAID_COMMISSION_PREFIX} : ${COMMISSION_DISPLAY.paidPlansRate} de commission. Les frais Stripe restent distincts.`
          }
        </p>

        {OFFRE_UNIQUE ? null : <LifetimeOffer />}

        <CustomSiteCta />

        {OFFRE_UNIQUE ? null : <GrowthJourney />}

        <FeatureCompare />

        <CustomPlatform />

        <p className="mt-6 text-center text-xs text-muted-foreground">{PRICING_COPY.note}</p>
      </Container>
    </section>
  )
}
