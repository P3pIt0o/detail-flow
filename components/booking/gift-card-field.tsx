"use client"

import { useState, useTransition } from "react"
import { Gift, Loader2 } from "lucide-react"
import { formatPrice } from "@/lib/format"
import { previewGiftCard } from "@/app/(site)/reservation/paiement/checkout-actions"

/**
 * Champ « Carte cadeau » de l'étape paiement. Le code est seulement VÉRIFIÉ ici
 * (aperçu de la couverture) ; la réservation du solde et le montant Stripe sont
 * décidés côté serveur au démarrage du paiement.
 */
export function GiftCardField({
  bookingId,
  chosenType,
  onContinue,
}: {
  bookingId: number
  chosenType?: "deposit" | "full_payment"
  /** `code` absent = continuer sans carte. */
  onContinue: (code?: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState<{ code: string; coveredCents: number; stripeCents: number } | null>(null)
  const [pending, startTransition] = useTransition()

  const verify = () => {
    setError(null)
    startTransition(async () => {
      const res = await previewGiftCard(bookingId, code, chosenType)
      if (!res.ok) {
        setApplied(null)
        setError(res.error)
        return
      }
      setApplied({ code, coveredCents: res.coveredCents, stripeCents: res.stripeCents })
    })
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2">
        <Gift className="size-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-card-foreground">Carte cadeau</h3>
      </div>

      {!open && !applied ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          J&apos;ai une carte cadeau
        </button>
      ) : null}

      {open && !applied ? (
        <div className="space-y-2">
          <label htmlFor="gift-code" className="text-sm text-muted-foreground">
            Code de la carte
          </label>
          <div className="flex gap-2">
            <input
              id="gift-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="CADEAU-XXXX-XXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm uppercase tracking-wider"
            />
            <button
              type="button"
              onClick={verify}
              disabled={pending || code.trim().length < 8}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Appliquer
            </button>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}

      {applied ? (
        <div className="space-y-3">
          <p className="text-sm text-card-foreground">
            Carte appliquée : <span className="font-semibold text-primary">−{formatPrice(applied.coveredCents)}</span>.{" "}
            {applied.stripeCents > 0
              ? `Il restera ${formatPrice(applied.stripeCents)} à payer par carte bancaire.`
              : "Votre réservation sera entièrement réglée avec cette carte."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onContinue(applied.code)}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              {applied.stripeCents > 0 ? "Payer le reste" : "Confirmer avec la carte cadeau"}
            </button>
            <button
              type="button"
              onClick={() => {
                setApplied(null)
                setCode("")
              }}
              className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground"
            >
              Retirer la carte
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onContinue(undefined)}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-card-foreground"
        >
          Continuer sans carte cadeau
        </button>
      )}
    </div>
  )
}
