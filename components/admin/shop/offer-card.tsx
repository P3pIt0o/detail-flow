import { ExternalLink } from "lucide-react"
import { formatPrice } from "@/lib/format"
import type { VisibleOffer } from "@/lib/shop/store"
import { SHOP_BADGE, formatDiscount, formatEndsOn } from "@/lib/shop/types"

/**
 * L111 — carte d'une offre partenaire (sans état : rendue côté serveur).
 * Les montants affichés sont ceux saisis au catalogue : aucun prix n'est calculé
 * à partir d'une remise. Le bouton passe par la route de comptage (lien classique,
 * jamais préchargé), qui redirige vers le site du partenaire.
 */
export function OfferCard({ offer, orderHref, imageSrc }: { offer: VisibleOffer; orderHref: string; imageSrc: string | null }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      {imageSrc ? (
        // Photo privée servie par /api/shop/image (compte connecté) : pas d'optimisation Next.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageSrc} alt="" loading="lazy" className="h-40 w-full bg-muted object-cover" />
      ) : null}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <span className="self-start rounded-md bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">{SHOP_BADGE}</span>
        <h3 className="text-base font-semibold text-foreground">{offer.name}</h3>
        <p className="text-sm text-muted-foreground">{offer.partnerName}</p>

        {offer.memberPriceCents !== null ? (
          <p className="text-xl font-bold text-foreground">
            {formatPrice(offer.memberPriceCents)}
            {offer.publicPriceCents !== null ? (
              <span className="ml-2 text-sm font-normal text-muted-foreground line-through">
                {formatPrice(offer.publicPriceCents)}
              </span>
            ) : null}
          </p>
        ) : null}
        {offer.discountBps !== null ? (
          <p className="text-xl font-bold text-foreground">{formatDiscount(offer.discountBps)}</p>
        ) : null}
        {offer.memberPriceCents === null && offer.publicPriceCents !== null ? (
          <p className="text-sm text-muted-foreground">Prix public : {formatPrice(offer.publicPriceCents)}</p>
        ) : null}
        {offer.promoCode ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-2 font-mono text-sm text-foreground">
            Code : <span className="select-all font-semibold">{offer.promoCode}</span>
          </p>
        ) : null}
        {offer.endsOn ? <p className="text-sm text-muted-foreground">Jusqu&apos;au {formatEndsOn(offer.endsOn)}</p> : null}

        <a
          href={orderHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Commander chez le partenaire
          <ExternalLink className="size-4" aria-hidden="true" />
        </a>
      </div>
    </article>
  )
}
