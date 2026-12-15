"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import type { VisibleOffer } from "@/lib/shop/store"
import { filterOffers, showShopSearch } from "@/lib/shop/types"
import { OfferCard } from "./offer-card"
import { OfferSheet } from "./offer-sheet"

/** `status` : état affiché sous la vignette (espace partenaire, L172). */
export type ShopOfferView = { offer: VisibleOffer; orderHref: string; imageSrc: string | null; status?: string }

/** L144 — grille filtrable sur place (rubriques + recherche) et fiche en feuille. */
export function ShopGrid({
  items,
  categories,
}: {
  items: ShopOfferView[]
  categories: { key: string; label: string }[]
}) {
  const [category, setCategory] = useState("tout")
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<number | null>(null)

  const offers = useMemo(() => items.map((i) => i.offer), [items])
  const shown = filterOffers(offers, category, query)
  const open = items.find((i) => i.offer.id === openId) ?? null
  const chip = (active: boolean) =>
    `min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors ${
      active ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-muted"
    }`

  return (
    <>
      {categories.length > 1 ? (
        <nav
          aria-label="Rubriques"
          className="sticky top-0 z-10 -mx-1 flex gap-2 overflow-x-auto bg-background/95 px-1 py-2 backdrop-blur"
        >
          {[{ key: "tout", label: "Tout" }, ...categories].map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={category === c.key}
              onClick={() => setCategory(c.key)}
              className={chip(category === c.key)}
            >
              {c.label}
            </button>
          ))}
        </nav>
      ) : null}

      {showShopSearch(offers.length) ? (
        <label className="relative block">
          <span className="sr-only">Rechercher un produit ou un fournisseur</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un produit ou un fournisseur"
            className="min-h-11 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm text-foreground"
          />
        </label>
      ) : null}

      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Aucun produit ne correspond.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {shown.map((o) => {
            const i = items.find((x) => x.offer.id === o.id)!
            return <OfferCard key={o.id} offer={o} imageSrc={i.imageSrc} status={i.status} onOpen={() => setOpenId(o.id)} />
          })}
        </div>
      )}

      <OfferSheet
        offer={open?.offer ?? null}
        orderHref={open?.orderHref ?? ""}
        imageSrc={open?.imageSrc ?? null}
        onClose={() => setOpenId(null)}
      />
    </>
  )
}
