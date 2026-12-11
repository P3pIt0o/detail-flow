"use client"

import { useCallback, useState, useTransition } from "react"
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js"
import { loadStripe, type Stripe } from "@stripe/stripe-js"
import { Loader2, ShieldCheck } from "lucide-react"
import { formatPrice } from "@/lib/format"
import { startGiftPurchaseAction } from "@/app/(site)/cartes-cadeaux/actions"

type Props = {
  fixedAmountsCents: number[]
  allowCustom: boolean
  minCustomCents: number
  maxCustomCents: number
}

const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

export function GiftCardPurchaseForm({ fixedAmountsCents, allowCustom, minCustomCents, maxCustomCents }: Props) {
  const [choice, setChoice] = useState<number | "custom">(fixedAmountsCents[0] ?? "custom")
  const [customEuros, setCustomEuros] = useState("")
  const [buyerName, setBuyerName] = useState("")
  const [buyerEmail, setBuyerEmail] = useState("")
  const [selfPrint, setSelfPrint] = useState(false)
  const [recipientName, setRecipientName] = useState("")
  const [recipientEmail, setRecipientEmail] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  const fetchClientSecret = useCallback(async () => clientSecret ?? "", [clientSecret])

  const amountCents = choice === "custom" ? Math.round(Number(customEuros.replace(",", ".")) * 100) : choice

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    if (!pk) {
      setError("Configuration de paiement incomplète.")
      return
    }
    startTransition(async () => {
      const res = await startGiftPurchaseAction({
        amountCents: Number.isFinite(amountCents) ? amountCents : 0,
        buyerName,
        buyerEmail,
        recipientName,
        recipientEmail: selfPrint ? "" : recipientEmail,
        message,
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setStripePromise(loadStripe(pk, { stripeAccount: res.connectedAccountId }))
      setClientSecret(res.clientSecret)
    })
  }

  if (clientSecret && stripePromise) {
    return (
      <div className="space-y-3">
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Paiement sécurisé traité par Stripe
        </p>
        <div id="checkout" className="overflow-hidden rounded-xl border border-border">
          <EmbeddedCheckoutProvider stripe={stripePromise} options={{ fetchClientSecret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-6 rounded-xl border border-border bg-card p-6">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-card-foreground">Montant</legend>
        <div className="flex flex-wrap gap-2">
          {fixedAmountsCents.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChoice(c)}
              aria-pressed={choice === c}
              className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                choice === c ? "border-primary bg-primary text-primary-foreground" : "border-border text-card-foreground"
              }`}
            >
              {formatPrice(c)}
            </button>
          ))}
          {allowCustom ? (
            <button
              type="button"
              onClick={() => setChoice("custom")}
              aria-pressed={choice === "custom"}
              className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                choice === "custom" ? "border-primary bg-primary text-primary-foreground" : "border-border text-card-foreground"
              }`}
            >
              Autre montant
            </button>
          ) : null}
        </div>
        {choice === "custom" ? (
          <div>
            <label htmlFor="gc-custom" className="text-sm text-muted-foreground">
              Montant en euros ({minCustomCents / 100} à {maxCustomCents / 100} €)
            </label>
            <input
              id="gc-custom"
              inputMode="decimal"
              value={customEuros}
              onChange={(e) => setCustomEuros(e.target.value)}
              className={`${inputCls} mt-1`}
              required
            />
          </div>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="gc-buyer" className="text-sm text-muted-foreground">Votre nom</label>
          <input id="gc-buyer" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} className={`${inputCls} mt-1`} required maxLength={120} />
        </div>
        <div>
          <label htmlFor="gc-buyer-email" className="text-sm text-muted-foreground">Votre e-mail</label>
          <input id="gc-buyer-email" type="email" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} className={`${inputCls} mt-1`} required />
        </div>
        <div>
          <label htmlFor="gc-rcpt" className="text-sm text-muted-foreground">Nom du bénéficiaire</label>
          <input id="gc-rcpt" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} className={`${inputCls} mt-1`} required maxLength={120} />
        </div>
        <div>
          <label htmlFor="gc-rcpt-email" className="text-sm text-muted-foreground">E-mail du bénéficiaire</label>
          <input
            id="gc-rcpt-email"
            type="email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className={`${inputCls} mt-1`}
            required={!selfPrint}
            disabled={selfPrint}
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-card-foreground">
        <input type="checkbox" checked={selfPrint} onChange={(e) => setSelfPrint(e.target.checked)} />
        Je l&apos;imprime moi-même (aucun e-mail envoyé au bénéficiaire)
      </label>

      <div>
        <label htmlFor="gc-msg" className="text-sm text-muted-foreground">Message (facultatif)</label>
        <textarea id="gc-msg" value={message} onChange={(e) => setMessage(e.target.value)} className={`${inputCls} mt-1`} rows={3} maxLength={500} />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Payer {Number.isFinite(amountCents) && amountCents > 0 ? formatPrice(amountCents) : ""}
      </button>
      <p className="text-center text-xs text-muted-foreground">
        Valable 12 mois, utilisable uniquement chez ce professionnel. Le solde non utilisé est conservé.
      </p>
    </form>
  )
}
