import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { GiftCardsManager } from "@/components/admin/gift-cards-manager"
import { listOpenGiftCardIncidents } from "@/lib/gift-cards/queries"
import { formatPrice } from "@/lib/format"
import { getGiftCardsAdminData } from "./actions"

export const metadata: Metadata = { title: "Cartes cadeaux" }
export const dynamic = "force-dynamic"

/** L74 — Cartes cadeaux. Tenant et rôle issus de la SESSION uniquement. */
export default async function CartesCadeauxAdminPage() {
  const { tenant, role } = await requireCompanyMember()
  const [{ settings, cards }, incidents] = await Promise.all([
    getGiftCardsAdminData(),
    listOpenGiftCardIncidents(tenant.id),
  ])
  return (
    <div className="space-y-6">
      {incidents.map((i) =>
        i.kind === "purchase_not_applied" ? (
          <p key={i.id} role="alert" className="rounded-xl border border-amber-600 bg-amber-500/10 px-4 py-3 text-sm">
            <strong>Paiement à régulariser</strong> : un achat de carte cadeau
            {i.amountCents ? ` de ${formatPrice(i.amountCents)}` : ""} a été encaissé, mais il n&apos;a pas pu être
            enregistré normalement. Vérifiez ce paiement dans Stripe et contactez DetailFlow.
          </p>
        ) : (
          <p key={i.id} role="alert" className="rounded-xl border border-amber-600 bg-amber-500/10 px-4 py-3 text-sm">
            <strong>Paiement à régulariser</strong> : réservation {i.reference ?? "supprimée"}
            {i.kind === "double_payment"
              ? ", payée en ligne alors qu'elle était déjà réglée par carte cadeau."
              : i.kind === "paid_after_completion"
                ? ", payée en ligne après la fin du rendez-vous. Vérifiez que le client n'a pas aussi réglé sur place."
                : i.kind === "refund_after_completion"
                  ? `, remboursée après la fin du rendez-vous : la carte ${i.code ?? "inconnue"} n'a pas été recréditée${i.amountCents ? ` (${formatPrice(i.amountCents)})` : ""}.`
                  : `, carte ${i.code ?? "inconnue"} non débitée${i.amountCents ? ` de ${formatPrice(i.amountCents)}` : ""}.`}
          </p>
        ),
      )}
      {cards
        .filter((c) => c.refundDueCents > 0)
        .map((c) => (
          <p key={`refund-${c.id}`} role="alert" className="rounded-xl border border-amber-600 bg-amber-500/10 px-4 py-3 text-sm">
            <strong>Remboursement à vérifier</strong> : carte {c.code}, {formatPrice(c.refundDueCents)} remboursés au-delà du solde disponible.
          </p>
        ))}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-balance">Cartes cadeaux</h1>
        <p className="text-sm text-muted-foreground text-pretty">
          Vendez des cartes cadeaux à vos clients, suivez leur solde et ajoutez celles vendues en main propre.
        </p>
      </div>
      <GiftCardsManager settings={settings} cards={cards} canEdit={role === "OWNER" || role === "ADMIN"} />
    </div>
  )
}
