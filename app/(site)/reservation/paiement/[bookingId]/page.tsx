import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { CreditCard } from "lucide-react"
import { resolveRequestTenant } from "@/lib/tenant"
import { getBookingByReference } from "@/lib/booking/queries"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { formatPrice, formatDateLong } from "@/lib/format"
import { ChoiceSummary, DueSummary, PaymentCheckout } from "@/components/booking/payment-checkout"
import { PaymentModeChoice } from "@/components/booking/payment-mode-choice"
import { STRIPE_MIN_CENTS } from "@/lib/payments/mode"
import { db } from "@/lib/db"
import { bookingPaymentMode, isDepositSettled, isGiftCardOnly, readBookingDeposit } from "@/lib/booking/deposit"

export const metadata: Metadata = {
  title: "Paiement de votre réservation",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function PaiementPage({
  params,
  searchParams,
}: {
  params: Promise<{ bookingId: string }>
  searchParams: Promise<{ ref?: string }>
}) {
  const { bookingId } = await params
  const { ref } = await searchParams
  const id = Number.parseInt(bookingId, 10)
  if (!Number.isInteger(id) || id <= 0 || !ref) notFound()

  const tenant = await resolveRequestTenant()
  if (!tenant) notFound()

  // Résumé de la réservation (borné au tenant). Montant relu côté serveur.
  const data = await getBookingByReference(ref, tenant.id)
  if (!data || data.booking.id !== id) notFound()

  const cfg = await getCompanyPaymentConfig(tenant.id)
  // Si les paiements ne sont pas disponibles, on ne bloque pas le client :
  // la réservation existe déjà. On renvoie vers la confirmation classique.
  if (!cfg?.paymentsEnabled || !cfg.canCollect || cfg.paymentMode === "none") {
    notFound()
  }

  const { booking, items } = data
  // L185 — virement ou « Pas d'acompte » : la page ne propose que la carte cadeau.
  const deposit = await readBookingDeposit(db, tenant.id, id)
  const giftOnly = isGiftCardOnly({
    mode: await bookingPaymentMode(db, tenant.id, cfg.paymentMode),
    depositStatus: deposit.status,
    depositCents: booking.depositCents,
  })
  const isChoice = !giftOnly && cfg.paymentMode === "choice"
  const isDeposit = !giftOnly && cfg.paymentMode === "deposit"
  // Acompte plafonné au total (jamais > total), cohérent avec le serveur.
  const depositCents = Math.min(booking.depositCents, booking.totalCents)
  const amountCents = isDeposit ? depositCents : booking.totalCents
  const remainingCents = Math.max(0, booking.totalCents - depositCents)

  // Snapshot promo durable enregistré sur la réservation (jamais recalculé).
  const promo = booking.promoCodeSnapshot as { code?: string } | null
  const promoCode = promo?.code ?? null
  const discountCents = booking.discountCents ?? 0
  // Prix initial = assiette avant remise et hors déplacement (services + options).
  const initialCents = booking.subtotalCents ?? booking.servicesCents + booking.optionsCents
  const travelFeeCents = booking.travelFeeCents ?? 0

  // Montant minimum encaissable par Stripe (0,50 € pour EUR). En dessous, on
  // n'ouvre PAS Stripe (qui refuserait) et on affiche une règle métier claire,
  // sans jamais substituer silencieusement un autre montant.
  const belowStripeMin = amountCents < STRIPE_MIN_CENTS
  // Mode "choice" : disponibilité de chaque option (encaissable en ligne).
  const depositAvailable = depositCents >= STRIPE_MIN_CENTS
  const fullAvailable = booking.totalCents >= STRIPE_MIN_CENTS

  return (
    <section className="min-h-[70vh] bg-background pb-16 pt-24 md:pt-28">
      <div className="mx-auto max-w-2xl px-4">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/15">
            <CreditCard className="h-7 w-7 text-primary" aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-balance font-serif text-2xl font-bold text-foreground sm:text-3xl">
            {giftOnly ? "Utiliser une carte cadeau" : "Finalisez votre réservation"}
          </h1>
          <p className="mt-2 text-pretty text-sm text-muted-foreground">
            Référence <span className="font-semibold text-foreground">{booking.reference}</span> ·{" "}
            <span className="capitalize">{formatDateLong(booking.date)}</span> à {booking.startTime}
          </p>
        </div>

        {/* Récapitulatif du montant */}
        <div className="mt-8 rounded-xl border border-border bg-card p-6">
          <h2 className="font-serif text-lg font-semibold text-card-foreground">Récapitulatif</h2>
          <ul className="mt-4 space-y-2 border-b border-border pb-4 text-sm">
            {items.map((it) => (
              <li key={it.id} className="flex items-start justify-between gap-3">
                <span className="text-card-foreground">
                  {it.serviceName}
                  <span className="text-muted-foreground"> · {it.vehicleTypeName}</span>
                </span>
                <span className="font-medium text-card-foreground">{formatPrice(it.priceCents)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Prix initial</dt>
              <dd className="text-card-foreground">{formatPrice(initialCents)}</dd>
            </div>
            {discountCents > 0 ? (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {promoCode ? `Code promo ${promoCode}` : "Remise"}
                </dt>
                <dd className="text-primary">−{formatPrice(discountCents)}</dd>
              </div>
            ) : null}
            {travelFeeCents > 0 ? (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Déplacement</dt>
                <dd className="text-card-foreground">{formatPrice(travelFeeCents)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="text-muted-foreground">{discountCents > 0 ? "Total après remise" : "Total de la prestation"}</dt>
              <dd className="text-card-foreground">{formatPrice(booking.totalCents)}</dd>
            </div>
            {isDeposit ? (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Reste à payer sur place</dt>
                <dd className="text-card-foreground">{formatPrice(remainingCents)}</dd>
              </div>
            ) : null}
            {giftOnly && booking.depositCents > 0 ? (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Acompte demandé</dt>
                <dd className="text-card-foreground">{formatPrice(depositCents)}</dd>
              </div>
            ) : null}
            {!isChoice ? (
              <DueSummary
                label={giftOnly ? "À payer en ligne" : isDeposit ? "Acompte à payer maintenant" : "À payer maintenant"}
                amountCents={giftOnly ? 0 : amountCents}
              />
            ) : (
              <ChoiceSummary />
            )}
          </dl>
        </div>

        {/* Checkout embarqué Stripe — sauf si le montant est sous le minimum Stripe */}
        <div className="mt-8">
          {giftOnly ? (
            isDepositSettled(deposit.status, booking.status) ? (
              <p className="text-center text-sm text-muted-foreground">
                {deposit.status === "received" ? "Votre acompte a bien été reçu." : "Votre réservation est confirmée."}
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-center text-sm text-muted-foreground">
                  Aucun paiement par carte bancaire n&apos;est demandé ici.
                  {booking.depositCents > 0
                    ? ` La carte cadeau doit couvrir au moins l’acompte de ${formatPrice(depositCents)}.`
                    : " Le reste se règle sur place."}
                  {deposit.status === "pending"
                    ? " Si vous avez déjà viré l’acompte, n’utilisez pas votre carte ici : indiquez son code au professionnel."
                    : ""}
                </p>
                <PaymentCheckout bookingId={id} onSiteOnly />
              </div>
            )
          ) : isChoice ? (
            <PaymentModeChoice
              bookingId={id}
              depositLabel={formatPrice(depositCents)}
              totalLabel={formatPrice(booking.totalCents)}
              remainingLabel={formatPrice(remainingCents)}
              depositAvailable={depositAvailable && depositCents > 0}
              fullAvailable={fullAvailable}
              belowMinLabel={`Montant inférieur au minimum accepté en ligne (${formatPrice(STRIPE_MIN_CENTS)})`}
            />
          ) : belowStripeMin ? (
            <div className="space-y-4">
            <div
              role="alert"
              className="rounded-xl border border-border bg-muted/50 p-6 text-sm leading-relaxed text-muted-foreground"
            >
              <p className="font-semibold text-foreground">Paiement en ligne indisponible pour ce montant</p>
              <p className="mt-2">
                Le montant à régler ({formatPrice(amountCents)}) est inférieur au minimum accepté par notre
                prestataire de paiement ({formatPrice(STRIPE_MIN_CENTS)}). Votre réservation reste enregistrée :
                le règlement sera effectué directement auprès du professionnel. Aucun autre montant ne vous sera
                prélevé en ligne.
              </p>
            </div>
            {/* L74 (D4) — la carte cadeau s'applique sur le total, sans Stripe. */}
            {booking.totalCents > 0 ? <PaymentCheckout bookingId={id} onSiteOnly /> : null}
            </div>
          ) : (
            <PaymentCheckout bookingId={id} />
          )}
        </div>
      </div>
    </section>
  )
}
