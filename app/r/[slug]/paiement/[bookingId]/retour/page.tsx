import { notFound } from "next/navigation"
import { CheckCircle2, Clock } from "lucide-react"
import { getCurrentTenant } from "@/lib/tenant"
import { getBookingPaymentReturnInfo } from "@/lib/payments/queries"
import { formatPrice, formatDateLong } from "@/lib/format"
import { tunnelHref } from "@/lib/booking-link/tunnel"
import { readBookingLinkSettings } from "@/lib/booking-link/settings"
import { BookingLinkFooter } from "@/components/booking-link/booking-link-home"
import { BookingLinkDraftClear, BookingLinkPaymentRecheck } from "@/components/booking-link/booking-link-draft-clear"

export const dynamic = "force-dynamic"

/**
 * L108 — Retour Stripe dans le tunnel. Comme la page standard : la confirmation
 * du paiement fait foi UNIQUEMENT via le webhook signé ; on lit l'état serveur,
 * borné au tenant de la requête. Seul lien : retour à la liste des prestations.
 */
export default async function BookingLinkPaymentReturnPage({
  params,
}: {
  params: Promise<{ slug: string; bookingId: string }>
}) {
  const { slug, bookingId } = await params
  const id = Number.parseInt(bookingId, 10)
  if (!Number.isInteger(id) || id <= 0) notFound()

  const tenant = await getCurrentTenant()
  if (!tenant || tenant.slug !== slug) notFound()

  // Bornée au tenant : une réservation d'un autre tenant renvoie null → 404.
  const info = await getBookingPaymentReturnInfo(id, tenant.id)
  if (!info) notFound()

  const paid = info.paid
  const confirmationText = readBookingLinkSettings(tenant.siteContent, tenant.id).confirmationText

  return (
    <div className="mx-auto max-w-lg px-4 pt-12 text-center">
      <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${paid ? "bg-primary/15" : "bg-muted"}`}>
        {paid ? (
          <CheckCircle2 className="h-8 w-8 text-primary" aria-hidden="true" />
        ) : (
          <Clock className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        )}
      </div>
      <h1 className="mt-6 text-balance text-2xl font-bold text-foreground">
        {paid ? "Paiement reçu, merci !" : "Paiement en cours de validation"}
      </h1>
      <p className="mt-2 text-pretty text-muted-foreground">
        {paid
          ? "Votre réservation est confirmée. Un email récapitulatif vous a été envoyé."
          : "Votre paiement est en cours de traitement. Vous recevrez un email de confirmation dès qu'il sera validé — inutile de payer à nouveau."}
      </p>
      {paid && confirmationText && (
        <p className="mt-4 whitespace-pre-line rounded-2xl bg-muted p-4 text-left text-sm leading-relaxed text-foreground">
          {confirmationText}
        </p>
      )}

      {paid ? (
        <dl className="mx-auto mt-8 max-w-sm space-y-2 rounded-xl border border-border bg-card p-6 text-left text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Montant réglé</dt>
            <dd className="font-semibold text-card-foreground">
              {formatPrice(info.paidCents)}
              {info.type === "deposit" ? " (acompte)" : ""}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Référence</dt>
            <dd className="font-medium text-card-foreground">{info.reference}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Rendez-vous</dt>
            <dd className="text-card-foreground">
              <span className="capitalize">{formatDateLong(info.date)}</span> à {info.startTime}
            </dd>
          </div>
          {info.remainingCents > 0 ? (
            <div className="flex justify-between gap-3 border-t border-border pt-2">
              <dt className="text-muted-foreground">Solde sur place</dt>
              <dd className="text-card-foreground">{formatPrice(info.remainingCents)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <div className="mt-8">
        <a
          href={tunnelHref(slug)}
          className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Revenir aux prestations
        </a>
      </div>
      {/* Cette page n'est atteinte qu'après le passage chez Stripe : même si le webhook est en retard, on
          n'offre plus de reprendre ce brouillon (risque de double réservation). */}
      <BookingLinkDraftClear slug={tenant.slug} reference={info.reference} />
      {!paid && <BookingLinkPaymentRecheck />}
      <BookingLinkFooter />
    </div>
  )
}
