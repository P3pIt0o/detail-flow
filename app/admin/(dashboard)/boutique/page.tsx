import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { listVisibleOffers, type VisibleOffer } from "@/lib/shop/store"
import { SHOP_INTRO, groupOffersByCategory, shopToday } from "@/lib/shop/types"
import { withTenant } from "@/lib/tenant-link"
import { ShopGrid } from "@/components/admin/shop/shop-grid"

export const metadata: Metadata = { title: "Boutique" }
export const dynamic = "force-dynamic"

/**
 * L111/L144 — Boutique : offres de fournisseurs partenaires.
 * Toutes formules, tous rôles. Aucune offre visible (ou tables absentes) → 404.
 */
export default async function BoutiquePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantParam } = await searchParams
  await requireCompanyMember()

  let offers: VisibleOffer[] = []
  try {
    offers = await listVisibleOffers(shopToday())
  } catch (e) {
    console.error("[boutique] lecture impossible", e)
  }
  if (offers.length === 0) notFound()

  const categories = groupOffersByCategory(offers).map((g) => ({ key: g.key, label: g.label }))
  const tenant = tenantParam ?? null
  const items = offers.map((offer) => ({
    offer,
    orderHref: withTenant(`/admin/boutique/commander/${offer.id}`, tenant),
    imageSrc: offer.imagePathname
      ? withTenant(`/api/shop/image?p=${encodeURIComponent(offer.imagePathname)}`, tenant)
      : null,
  }))

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Boutique</h1>
        <p className="mt-1 text-sm text-muted-foreground">{SHOP_INTRO}</p>
      </div>
      <ShopGrid items={items} categories={categories} />
    </div>
  )
}
