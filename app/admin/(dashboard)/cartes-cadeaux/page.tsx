import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { GiftCardsManager } from "@/components/admin/gift-cards-manager"
import { getGiftCardsAdminData } from "./actions"

export const metadata: Metadata = { title: "Cartes cadeaux" }
export const dynamic = "force-dynamic"

/** L74 — Cartes cadeaux. Tenant et rôle issus de la SESSION uniquement. */
export default async function CartesCadeauxAdminPage() {
  const { role } = await requireCompanyMember()
  const { settings, cards } = await getGiftCardsAdminData()
  return (
    <div className="space-y-6">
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
