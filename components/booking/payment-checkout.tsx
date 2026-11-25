"use client"

import { useCallback, useEffect, useState } from "react"
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js"
import { loadStripe, type Stripe } from "@stripe/stripe-js"
import { Loader2, ShieldCheck } from "lucide-react"
import { giftCardsEnabledForCheckout, startBookingCheckout } from "@/app/(site)/reservation/paiement/checkout-actions"
import { GiftCardField } from "@/components/booking/gift-card-field"

/**
 * Checkout embarqué Stripe pour régler une réservation. En mode Connect,
 * Stripe.js doit être chargé pour le compte connecté du professionnel.
 * Aucune donnée bancaire ne transite par DetailFlow : Stripe gère la saisie.
 * L74 : si le pro a activé les cartes cadeaux, le champ « Carte cadeau » est
 * proposé AVANT l'ouverture de Stripe (sinon comportement inchangé).
 */
export function PaymentCheckout({
  bookingId,
  chosenType,
}: {
  bookingId: number
  /** Choix client transmis en mode "choice" (sinon le mode tenant décide). */
  chosenType?: "deposit" | "full_payment"
}) {
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null)
  const [status, setStatus] = useState<"loading" | "gift" | "ready" | "paid" | "giftPaid" | "error">("loading")
  const [error, setError] = useState<string | null>(null)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  // "checking" → "asking" (champ carte) → "done" (paiement démarré).
  const [giftGate, setGiftGate] = useState<"checking" | "asking" | "done">("checking")
  const [giftCode, setGiftCode] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let enabled = false
      try {
        enabled = await giftCardsEnabledForCheckout()
      } catch {
        enabled = false
      }
      if (cancelled) return
      setGiftGate(enabled ? "asking" : "done")
      if (enabled) setStatus("gift")
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (giftGate !== "done") return
    let cancelled = false
    setStatus("loading")
    const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    ;(async () => {
      const res = await startBookingCheckout(bookingId, chosenType, giftCode)
      if (cancelled) return
      if (!res.ok) {
        setError(res.error)
        setStatus("error")
        return
      }
      if ("alreadyPaid" in res) {
        setStatus("paid")
        return
      }
      if ("giftCovered" in res) {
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
  }, [bookingId, chosenType, giftGate, giftCode])

  const fetchClientSecret = useCallback(async () => clientSecret ?? "", [clientSecret])

  if (status === "gift") {
    return (
      <GiftCardField
        bookingId={bookingId}
        chosenType={chosenType}
        onContinue={(code) => {
          setGiftCode(code)
          setGiftGate("done")
        }}
      />
    )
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
        <p className="font-semibold text-foreground">Paiement déjà réglé</p>
        <p className="mt-1 text-sm text-muted-foreground">Cette réservation a déjà été payée. Merci !</p>
      </div>
    )
  }

  if (status === "giftPaid") {
    return (
      <div className="rounded-xl border border-primary/40 bg-primary/10 p-6 text-center">
        <p className="font-semibold text-foreground">Réservation confirmée</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Votre carte cadeau a réglé la totalité. Un e-mail de confirmation vous a été envoyé. Merci !
        </p>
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
      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        Paiement sécurisé traité par Stripe
      </p>
      <div id="checkout" className="overflow-hidden rounded-xl border border-border">
        {stripePromise ? (
          <EmbeddedCheckoutProvider stripe={stripePromise} options={{ fetchClientSecret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        ) : null}
      </div>
    </div>
  )
}
