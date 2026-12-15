import { formatPrice } from "@/lib/format"
import type { VisibleOffer } from "@/lib/shop/store"
import { offerBadge } from "@/lib/shop/types"

/**
 * L144 — vignette d'une offre : photo carrée, produit entier, pastille d'économie.
 * Les montants affichés sont ceux saisis au catalogue : aucun prix n'est calculé
 * à partir d'une remise. Un toucher ouvre la fiche (feuille).
 */
export function OfferCard({
  offer,
  imageSrc,
  onOpen,
  status,
}: {
  offer: VisibleOffer
  imageSrc: string | null
  onOpen: () => void
  status?: string
}) {
  const badge = offerBadge(offer)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 flex-col overflow-hidden rounded-2xl border border-border bg-card text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div className="relative aspect-square w-full bg-white">
        {imageSrc ? (
          // Photo privée servie par /api/shop/image (compte connecté) : pas d'optimisation Next.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc} alt="" loading="lazy" className="size-full object-contain p-2" />
        ) : null}
        {badge ? (
          <span className={`absolute left-2 top-2 rounded-md px-2 py-0.5 text-sm font-bold text-white ${badge === "Code promo" ? "bg-[#141821]" : "bg-[#0F7A47]"}`}>
            {badge}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="text-sm text-muted-foreground">{offer.partnerName}</p>
        <h3 className="line-clamp-2 text-sm font-semibold text-foreground">{offer.name}</h3>
        {offer.memberPriceCents !== null ? (
          <p className="mt-auto text-base font-bold text-foreground">
            {formatPrice(offer.memberPriceCents)}
            {offer.publicPriceCents !== null ? (
              <span className="ml-2 text-sm font-normal text-muted-foreground line-through">
                {formatPrice(offer.publicPriceCents)}
              </span>
            ) : null}
          </p>
        ) : offer.discountBps !== null || offer.promoCode ? (
          <p className="mt-auto text-sm font-semibold text-foreground">{offerBadge({ ...offer, publicPriceCents: null })}</p>
        ) : offer.publicPriceCents !== null ? (
          <p className="mt-auto text-sm text-muted-foreground">Prix public : {formatPrice(offer.publicPriceCents)}</p>
        ) : null}
        {status ? (
          <p className="self-start rounded-md border border-border px-2 py-0.5 text-sm text-foreground">{status}</p>
        ) : null}
      </div>
    </button>
  )
}
