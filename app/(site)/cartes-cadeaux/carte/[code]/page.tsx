import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { resolvePublicRequestTenant } from "@/lib/tenant"
import { getCardByCode } from "@/lib/gift-cards/queries"
import { isUsableCard } from "@/lib/gift-cards/logic"
import { PrintableGiftCard } from "@/components/gift-cards/printable-card"

export const metadata: Metadata = { title: "Votre carte cadeau", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/**
 * Carte imprimable. Recherche BORNÉE au tenant résolu côté serveur : le code
 * d'un autre pro donne le même 404 qu'un code inexistant.
 */
export default async function CarteCadeauPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) notFound()
  const card = await getCardByCode(tenant.id, decodeURIComponent(code))
  if (!card) notFound()

  return (
    <section className="min-h-[70vh] bg-background py-12">
      <div className="mx-auto max-w-2xl space-y-6 px-4">
        <PrintableGiftCard
          businessName={tenant.name}
          code={card.code}
          amountCents={card.initialCents}
          balanceCents={card.balanceCents}
          expiresAt={card.expiresAt}
          recipientName={card.recipientName}
          buyerName={card.buyerName}
          message={card.message}
          usable={isUsableCard(card, new Date())}
        />
        <p className="text-center text-sm text-muted-foreground print:hidden">
          Pour imprimer cette carte, utilisez la fonction « Imprimer » de votre navigateur (Ctrl/⌘ + P).
        </p>
      </div>
    </section>
  )
}
