"use client"

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js"
import { loadStripe, type Stripe } from "@stripe/stripe-js"
import { usePathname } from "next/navigation"
import { Loader2, ShieldCheck } from "lucide-react"
import { giftCardsEnabledForCheckout, startBookingCheckout } from "@/app/(site)/reservation/paiement/checkout-actions"
import { GiftCardField } from "@/components/booking/gift-card-field"
import { formatPrice } from "@/lib/format"

/** L74 — carte appliquée au paiement affiché, partagée avec le récapitulatif de la page. */
type AppliedGift = { code: string; coveredCents: number; stripeCents: number; remainingCents: number }

let appliedGift: AppliedGift | null = null
const listeners = new Set<() => void>()

function publishGift(next: AppliedGift | null) {
  appliedGift = next
  listeners.forEach((l) => l())
}

function subscribeGift(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function useAppliedGift() {
  return useSyncExternalStore(
    subscribeGift,
    () => appliedGift,
    () => null,
  )
}

/**
 * Ligne « À payer maintenant » du récapitulatif : sans carte, le montant d'origine ;
 * avec carte, la part déduite, le nouveau montant et le reste à payer sur place.
 */
export function DueSummary({ label, amountCents }: { label: string; amountCents: number }) {
  const gift = useAppliedGift()
  return (
    <>
      {gift ? (
        <>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Carte cadeau {gift.code.toUpperCase()}</dt>
            <dd className="text-primary">−{formatPrice(gift.coveredCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Reste à payer sur place</dt>
            <dd className="text-card-foreground">{formatPrice(gift.remainingCents)}</dd>
          </div>
        </>
      ) : null}
      <div className="mt-1 flex justify-between border-t border-border pt-2 text-base font-semibold">
        <dt className="text-card-foreground">{label}</dt>
        <dd className="text-primary">{formatPrice(gift ? gift.stripeCents : amountCents)}</dd>
      </div>
    </>
  )
}

/** Mode « choice » : l'invite au choix, puis les lignes de la carte une fois appliquée. */
export function ChoiceSummary() {
  const gift = useAppliedGift()
  if (gift) return <DueSummary label="À payer maintenant" amountCents={gift.stripeCents} />
  return (
    <p className="mt-1 border-t border-border pt-3 text-sm text-muted-foreground">
      Choisissez ci-dessous de régler l&apos;acompte ou la totalité.
    </p>
  )
}

/**
 * Checkout embarqué Stripe pour régler une réservation. En mode Connect,
 * Stripe.js doit être chargé pour le compte connecté du professionnel.
 * Aucune donnée bancaire ne transite par DetailFlow : Stripe gère la saisie.
 * L74 : le paiement s'ouvre IMMÉDIATEMENT ; si des cartes cadeaux sont
 * utilisables, le champ « Carte cadeau » est visible AVANT le paiement
 * (appliquer une carte relance un paiement pour le reste à payer).
 * `onSiteOnly` : rien à encaisser en ligne, seule la carte cadeau est proposée.
 */
export function PaymentCheckout({
  bookingId,
  chosenType,
  onSiteOnly = false,
}: {
  bookingId: number
  /** Choix client transmis en mode "choice" (sinon le mode tenant décide). */
  chosenType?: "deposit" | "full_payment"
  onSiteOnly?: boolean
}) {
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "paid" | "giftPaid" | "giftRefused" | "error">("loading")
  const [error, setError] = useState<string | null>(null)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  const [giftEnabled, setGiftEnabled] = useState(false)
  const [giftCode, setGiftCode] = useState<string | undefined>(undefined)
  const [giftResult, setGiftResult] = useState<{
    giftCents: number
    remainingCents: number
    paymentType: "deposit" | "full_payment"
  } | null>(null)
  const inTunnel = (usePathname() ?? "").startsWith("/r/")

  useEffect(() => {
    let cancelled = false
    publishGift(null)
    giftCardsEnabledForCheckout()
      .then((enabled) => {
        if (!cancelled) setGiftEnabled(enabled)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      publishGift(null)
    }
  }, [])

  useEffect(() => {
    // Sans montant en ligne, le serveur n'est appelé qu'avec un code.
    if (onSiteOnly && !giftCode) {
      setStatus("ready")
      return
    }
    let cancelled = false
    setStatus("loading")
    const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    ;(async () => {
      // L108 : dans le tunnel /r/<slug>, le retour Stripe reste dans le tunnel (drapeau seul, URL construite par le serveur).
      const res = await startBookingCheckout(bookingId, chosenType, giftCode, inTunnel ? "tunnel" : undefined)
      if (cancelled) return
      if (!res.ok) {
        setError(res.error)
        // Code refusé : le message reste affiché, aucun paiement au plein tarif
        // n'est relancé sans une action du client.
        if (giftCode) publishGift(null)
        setStatus(giftCode ? "giftRefused" : "error")
        return
      }
      if ("alreadyPaid" in res) {
        setStatus("paid")
        return
      }
      if ("giftCovered" in res) {
        setGiftResult({ giftCents: res.giftCents, remainingCents: res.remainingCents, paymentType: res.paymentType })
        setStatus("giftPaid")
        return
      }
      if (!pk) {
        setError("Configuration de paiement incomplète.")
        setStatus("error")
        return
      }
      // Stripe.js chargé POUR le compte connecté (isolation Connect).
      setStripePromise(loadStripe(pk, { stripeAccount: res.connectedAccountId }))
      setClientSecret(res.clientSecret)
      setStatus("ready")
    })()
    return () => {
      cancelled = true
    }
  }, [bookingId, chosenType, giftCode, onSiteOnly, inTunnel])

  const fetchClientSecret = useCallback(async () => clientSecret ?? "", [clientSecret])

  const removeGift = () => {
    publishGift(null)
    setError(null)
    setGiftCode(undefined)
  }

  if (status === "loading") {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        <span>Préparation du paiement sécurisé…</span>
      </div>
    )
  }

  if (status === "paid") {
    return (
      <div className="rounded-xl border border-primary/40 bg-primary/10 p-6 text-center">
        <p className="font-semibold text-foreground">Règlement déjà enregistré</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Le paiement de cette réservation a déjà été enregistré. Merci !
        </p>
      </div>
    )
  }

  if (status === "giftPaid" && giftResult) {
    const rest = giftResult.remainingCents
    return (
      <div className="rounded-xl border border-primary/40 bg-primary/10 p-6 text-center">
        <p className="font-semibold text-foreground">Réservation confirmée</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {rest > 0
            ? `${onSiteOnly || giftResult.paymentType !== "deposit" ? "Carte cadeau enregistrée" : "Acompte réglé"} (${formatPrice(giftResult.giftCents)} par carte cadeau), reste ${formatPrice(rest)} à payer sur place.`
            : "Votre carte cadeau a réglé la totalité. Merci !"}
        </p>
      </div>
    )
  }

  if (status === "giftRefused") {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center">
        <p className="font-semibold text-foreground">Carte cadeau non appliquée</p>
        <p role="alert" className="mt-1 text-sm text-muted-foreground">
          {error}
        </p>
        <button
          type="button"
          onClick={removeGift}
          className="mt-3 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {onSiteOnly ? "Essayer un autre code" : "Revenir au paiement sans la carte"}
        </button>
      </div>
    )
  }

  if (status === "error") {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center">
        <p className="font-semibold text-foreground">Paiement indisponible</p>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {giftEnabled ? (
        <GiftCardField
          bookingId={bookingId}
          chosenType={chosenType}
          appliedCode={giftCode}
          onApply={(code, coveredCents, stripeCents, remainingCents) => {
            publishGift({ code, coveredCents, stripeCents, remainingCents })
            setGiftCode(code)
          }}
          onRemove={removeGift}
        />
      ) : null}
      {onSiteOnly ? null : (
        <>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Paiement sécurisé traité par Stripe
          </p>
          <div id="checkout" className="overflow-hidden rounded-xl border border-border">
            {stripePromise ? (
              <EmbeddedCheckoutProvider key={clientSecret ?? "none"} stripe={stripePromise} options={{ fetchClientSecret }}>
                <EmbeddedCheckout />
              </EmbeddedCheckoutProvider>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
