import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { CheckCircle2, Clock } from "lucide-react"
import { resolvePublicRequestTenant } from "@/lib/tenant"
import { withTenant } from "@/lib/tenant-link"
import { formatPrice } from "@/lib/format"
import { getPurchaseStatusBySession } from "@/lib/gift-cards/queries"

export const metadata: Metadata = { title: "Carte cadeau", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/**
 * Retour après paiement. La carte n'existe QUE si le webhook signé l'a créée :
 * ici on lit seulement l'état serveur (borné au tenant), jamais le session_id comme preuve.
 */
export default async function CarteCadeauMerciPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>
}) {
  const { session_id } = await searchParams
  if (!session_id || !session_id.startsWith("cs_") || session_id.length > 200) notFound()
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) notFound()
  const info = await getPurchaseStatusBySession(tenant.id, session_id)
  if (!info) notFound()
  const ready = info.status === "paid" && info.code

  return (
    <section className="min-h-[70vh] bg-background py-16">
      <div className="mx-auto max-w-lg px-4 text-center">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${ready ? "bg-primary/15" : "bg-muted"}`}>
          {ready ? (
            <CheckCircle2 className="h-8 w-8 text-primary" aria-hidden="true" />
          ) : (
            <Clock className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        {ready ? (
          <>
            <h1 className="mt-6 font-serif text-2xl font-bold text-foreground">Merci, votre carte cadeau est prête</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Carte de {formatPrice(info.amountCents)} pour {info.recipientName}.
              {info.buyerEmailSent ? " Un e-mail de confirmation vous a été envoyé." : ""}
            </p>
            <Link
              href={withTenant(`/cartes-cadeaux/carte/${info.code}`, tenant.slug)}
              className="mt-6 inline-block rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground"
            >
              Voir / imprimer la carte
            </Link>
          </>
        ) : info.status === "cancelled" || info.status === "refunded" ? (
          <h1 className="mt-6 font-serif text-2xl font-bold text-foreground">Cet achat n&apos;a pas abouti</h1>
        ) : (
          <>
            <h1 className="mt-6 font-serif text-2xl font-bold text-foreground">Paiement en cours de confirmation</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Votre carte sera envoyée par e-mail dès que le paiement sera confirmé. Vous pouvez actualiser cette page dans un instant.
            </p>
          </>
        )}
      </div>
    </section>
  )
}
