import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { listVisibleOffers, type VisibleOffer } from "@/lib/shop/store"
import { SHOP_INTRO, groupOffersByCategory, shopToday } from "@/lib/shop/types"
import { withTenant } from "@/lib/tenant-link"
import { OfferCard } from "@/components/admin/shop/offer-card"

export const metadata: Metadata = { title: "Boutique" }
export const dynamic = "force-dynamic"

/**
 * L111 — Boutique : offres de fournisseurs partenaires, rangées par rubrique.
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

  const groups = groupOffersByCategory(offers)
  const tenant = tenantParam ?? null

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Boutique</h1>
        <p className="mt-1 text-sm text-muted-foreground">{SHOP_INTRO}</p>
      </div>

      {groups.length > 1 ? (
        <nav aria-label="Rubriques" className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <a
              key={g.key}
              href={`#boutique-${g.key}`}
              className="rounded-full border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
            >
              {g.label}
            </a>
          ))}
        </nav>
      ) : null}

      {groups.map((g) => (
        <section key={g.key} id={`boutique-${g.key}`} aria-labelledby={`boutique-${g.key}-titre`} className="scroll-mt-20">
          <h2
            id={`boutique-${g.key}-titre`}
            className="px-1 pb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground"
          >
            {g.label}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.offers.map((offer) => (
              <OfferCard
                key={offer.id}
                offer={offer}
                orderHref={withTenant(`/admin/boutique/commander/${offer.id}`, tenant)}
                imageSrc={
                  offer.imagePathname
                    ? withTenant(`/api/shop/image?p=${encodeURIComponent(offer.imagePathname)}`, tenant)
                    : null
                }
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
