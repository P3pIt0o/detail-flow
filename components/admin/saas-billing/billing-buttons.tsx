"use client"

import { useState, useTransition } from "react"
import { Check, Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { SaasAdminCheckoutPlan } from "@/lib/billing/saas-admin"
import {
  openSaasPortalAction,
  resumeSaasSubscriptionAction,
  startSaasCheckoutAction,
  type SaasBillingActionResult,
} from "@/app/admin/(dashboard)/abonnement/actions"

function useRedirectAction() {
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  function run(action: () => Promise<SaasBillingActionResult>) {
    setError(null)
    startTransition(async () => {
      const result = await action()
      if (result.ok) window.location.assign(result.url)
      else setError(result.error)
    })
  }
  return { error, isPending, run }
}

function ActionError({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <p role="alert" className="text-sm leading-relaxed text-destructive">
      {error}
    </p>
  )
}

export function SaasCheckoutButton({
  plan,
  label,
  featured,
  interval,
}: {
  plan: SaasAdminCheckoutPlan
  label: string
  featured?: boolean
  interval?: "month" | "year"
}) {
  const { error, isPending, run } = useRedirectAction()
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant={featured ? "default" : "outline"}
        className="w-full"
        onClick={() => run(() => startSaasCheckoutAction(plan, interval))}
        disabled={isPending}
      >
        {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        {isPending ? "Redirection vers Stripe…" : label}
      </Button>
      <ActionError error={error} />
    </div>
  )
}

const formatEuros = (cents: number) =>
  (cents / 100).toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })

/**
 * L112 — carte de l'offre unique « DetailFlow » avec bascule Mensuel / Annuel (mensuel au chargement).
 * La bascule n'apparaît que si le Price annuel est configuré ; le serveur revalide tout (formule, périodicité).
 */
export function SaasAllInOfferCard({
  plan,
  name,
  monthlyPriceCents,
  yearlyPriceCents,
  yearlyAvailable,
  highlights,
  isOwner,
  trialEligible,
  available,
}: {
  /** L89 — faux : Price mensuel absent, aucun achat possible. */
  available: boolean
  trialEligible: boolean
  plan: SaasAdminCheckoutPlan
  name: string
  monthlyPriceCents: number
  yearlyPriceCents: number
  yearlyAvailable: boolean
  highlights: string[]
  isOwner: boolean
}) {
  const [interval, setBillingInterval] = useState<"month" | "year">("month")
  const yearly = available && yearlyAvailable && interval === "year"
  return (
    <article className="flex flex-col gap-4 rounded-xl border-2 border-primary bg-card p-5 text-card-foreground">
      {available ? null : (
        <Badge variant="secondary" className="self-start">
          Bientôt disponible
        </Badge>
      )}
      {available && yearlyAvailable ? (
        <div role="radiogroup" aria-label="Périodicité" className="inline-flex self-start rounded-full border border-border p-0.5 text-sm">
          {(
            [
              ["month", "Mensuel"],
              ["year", "Annuel · 2 mois offerts"],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={interval === value}
              onClick={() => setBillingInterval(value)}
              className={
                interval === value
                  ? "rounded-full bg-foreground px-3 py-1.5 font-semibold text-background"
                  : "rounded-full px-3 py-1.5 font-semibold text-muted-foreground"
              }
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">{name}</h3>
        <p>
          <span className="text-2xl font-semibold">{formatEuros(yearly ? yearlyPriceCents : monthlyPriceCents)}</span>
          <span className="text-sm text-muted-foreground">{yearly ? "/an" : "/mois"}</span>
        </p>
      </div>
      {available ? (
        <ul className="flex flex-col gap-2">
          {highlights.map((h) => (
            <li key={h} className="flex items-start gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              {h}
            </li>
          ))}
        </ul>
      ) : null}
      {!available ? (
        <Button type="button" variant="outline" className="w-full" disabled>
          Bientôt disponible
        </Button>
      ) : isOwner ? (
        <div className="mt-auto">
          <SaasCheckoutButton plan={plan} label={trialEligible ? `Essayer ${name}` : "S'abonner"} featured interval={yearly ? "year" : "month"} />
        </div>
      ) : null}
    </article>
  )
}

/** L89 — reprise d'un abonnement en pause ; les accès reviennent avec le webhook. */
export function SaasResumeButton() {
  const [result, setResult] = useState<Awaited<ReturnType<typeof resumeSaasSubscriptionAction>> | null>(null)
  const [isPending, startTransition] = useTransition()
  if (result?.ok && !result.invoiceUrl) {
    return (
      <p role="status" className="text-sm leading-relaxed text-foreground">
        Abonnement repris. Vos accès reviennent dans quelques instants : rechargez la page.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        className="min-h-11 w-full sm:w-auto sm:self-start"
        onClick={() =>
          startTransition(async () => {
            const next = await resumeSaasSubscriptionAction()
            // Facture à confirmer (3-D Secure, carte refusée) : page de paiement Stripe.
            if (next.ok && next.invoiceUrl) window.location.assign(next.invoiceUrl)
            setResult(next)
          })
        }
        disabled={isPending || Boolean(result?.ok)}
      >
        {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        {isPending ? "Reprise en cours…" : "Reprendre mon abonnement"}
      </Button>
      <ActionError error={result && !result.ok ? result.error : null} />
    </div>
  )
}

export function SaasPortalButton() {
  const { error, isPending, run } = useRedirectAction()
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full sm:w-auto sm:self-start"
        onClick={() => run(openSaasPortalAction)}
        disabled={isPending}
      >
        {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        {isPending ? "Ouverture…" : "Gérer ma facturation"}
      </Button>
      <ActionError error={error} />
    </div>
  )
}
