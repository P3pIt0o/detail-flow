import { Gift } from "lucide-react"
import { formatDateLong, formatPrice } from "@/lib/format"

/** Carte cadeau imprimable (aux couleurs du site du pro via les variables de thème). */
export function PrintableGiftCard({
  businessName,
  code,
  amountCents,
  balanceCents,
  expiresAt,
  recipientName,
  buyerName,
  message,
  usable,
  logoSrc,
  accent,
}: {
  logoSrc?: string
  /** Couleur principale du pro (#rrggbb) ; sinon la couleur du thème. */
  accent?: string | null
  businessName: string
  code: string
  amountCents: number
  balanceCents: number
  expiresAt: Date
  recipientName: string | null
  buyerName: string | null
  message: string | null
  usable: boolean
}) {
  return (
    <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border-2 border-primary bg-card shadow-sm print:shadow-none">
      <div
        className="flex items-center gap-2 bg-primary px-6 py-4 text-primary-foreground"
        style={accent ? { backgroundColor: accent, color: "#fff" } : undefined}
      >
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/company-logo
          <img src={logoSrc} alt="" className="h-10 w-auto max-w-32 object-contain" />
        ) : (
          <Gift className="size-5" aria-hidden="true" />
        )}
        <span className="font-serif text-lg font-bold">{businessName}</span>
      </div>
      <div className="space-y-4 px-6 py-6 text-center">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Carte cadeau</p>
        <p className="font-serif text-4xl font-bold text-card-foreground">{formatPrice(amountCents)}</p>
        {recipientName ? (
          <p className="text-sm text-card-foreground">
            Pour <strong>{recipientName}</strong>
            {buyerName ? <> · de la part de <strong>{buyerName}</strong></> : null}
          </p>
        ) : null}
        {message ? <p className="rounded-lg bg-muted px-4 py-3 text-sm italic text-card-foreground">{message}</p> : null}
        <div className="rounded-xl border-2 border-dashed border-primary px-4 py-3">
          <p className="text-xs text-muted-foreground">Code</p>
          <p className="font-mono text-2xl font-bold tracking-widest text-primary">{code}</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Valable jusqu&apos;au {formatDateLong(expiresAt)}
          {balanceCents < amountCents ? ` · solde actuel ${formatPrice(balanceCents)}` : ""}
        </p>
        {!usable ? <p className="text-sm font-semibold text-destructive">Cette carte n&apos;est plus utilisable.</p> : null}
        <p className="text-xs text-muted-foreground">
          À saisir dans le champ « Carte cadeau » au moment du paiement de votre réservation.
        </p>
      </div>
    </div>
  )
}
