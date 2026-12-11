import type { PublicGalleryItem } from "@/lib/public-gallery"
import { cn } from "@/lib/utils"
import { BeforeAfterSlider } from "@/components/booking-link/before-after-slider"

/**
 * L157 — « Nos réalisations » : paires avant/après du detailer, en défilement.
 * Les données viennent de `getPublicGallery()` (déjà filtrée par le tenant
 * courant). Section masquée s'il n'y a aucune réalisation.
 */
export function BookingLinkGallery({ items }: { items: PublicGalleryItem[] }) {
  if (items.length === 0) return null
  return (
    <section className="mt-8" aria-labelledby="link-gallery-title">
      <h2 id="link-gallery-title" className="mb-3 text-xl font-bold text-foreground">
        Nos réalisations
      </h2>
      <ul className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
        {items.map((item) => (
          <li key={item.id} className={cn("shrink-0 snap-start", items.length > 1 ? "w-[85%]" : "w-full")}>
            <BeforeAfterSlider before={item.beforeImageUrl} after={item.afterImageUrl} title={item.title} />
            {item.title && <p className="mt-2 text-sm font-semibold text-foreground">{item.title}</p>}
            {item.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.description}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
