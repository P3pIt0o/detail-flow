"use client"

import { useState, useTransition } from "react"
import { Gift, Loader2 } from "lucide-react"
import { formatPrice } from "@/lib/format"
import { previewGiftCard } from "@/app/(site)/reservation/paiement/checkout-actions"

/**
 * Lien « J'ai une carte cadeau » placé SOUS le paiement. Le code est d'abord
 * VÉRIFIÉ (aperçu de la couverture) ; la réservation du solde et le montant
 * Stripe sont décidés côté serveur quand le paiement est relancé.
 */
export function GiftCardField({
  bookingId,
  chosenType,
  appliedCode,
  onApply,
  onRemove,
}: {
  bookingId: number
  chosenType?: "deposit" | "full_payment"
  /** Code déjà appliqué au paiement en cours. */
  appliedCode?: string
  onApply: (code: string, coveredCents: number, stripeCents: number, remainingCents: number) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{
    code: string
    coveredCents: number
    stripeCents: number
    remainingCents: number
  } | null>(null)
  const [pending, startTransition] = useTransition()

  const verify = () => {
    setError(null)
    startTransition(async () => {
      const res = await previewGiftCard(bookingId, code, chosenType)
      if (!res.ok) {
        setPreview(null)
        setError(res.error)
        return
      }
      setPreview({
        code,
        coveredCents: res.coveredCents,
        stripeCents: res.stripeCents,
        remainingCents: res.remainingCents,
      })
    })
  }

  if (appliedCode) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
        <span className="flex items-center gap-2 text-card-foreground">
          <Gift className="size-4 text-primary" aria-hidden="true" />
          Carte cadeau appliquée
        </span>
        <button
          type="button"
          onClick={() => {
            setPreview(null)
            setCode("")
            setOpen(false)
            onRemove()
          }}
          className="text-muted-foreground underline-offset-4 hover:underline"
        >
          Retirer
        </button>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="text-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <Gift className="size-4" aria-hidden="true" />
          J&apos;ai une carte cadeau
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-4">
      <label htmlFor="gift-code" className="text-sm text-muted-foreground">
        Code de la carte cadeau
      </label>
      <div className="flex gap-2">
        <input
          id="gift-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value)
            setPreview(null)
          }}
          placeholder="CADEAU-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm uppercase tracking-wider"
        />
        <button
          type="button"
          onClick={verify}
          disabled={pending || code.trim().length === 0}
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
      {preview ? (
        <div className="space-y-2">
          <p className="text-sm text-card-foreground">
            Carte valable : <span className="font-semibold text-primary">−{formatPrice(preview.coveredCents)}</span>.{" "}
            {preview.stripeCents > 0
              ? `Il restera ${formatPrice(preview.stripeCents)} à payer par carte bancaire.`
              : preview.remainingCents > 0
                ? `Après la carte, il restera ${formatPrice(preview.remainingCents)} à payer sur place.`
                : "Votre réservation sera entièrement réglée avec cette carte."}
          </p>
          <button
            type="button"
            onClick={() => onApply(preview.code, preview.coveredCents, preview.stripeCents, preview.remainingCents)}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            {preview.stripeCents > 0 ? "Payer le reste" : "Confirmer avec la carte cadeau"}
          </button>
        </div>
      ) : null}
    </div>
  )
}
