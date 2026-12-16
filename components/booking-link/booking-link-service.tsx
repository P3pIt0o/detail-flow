import { ChevronDown, ChevronLeft } from "lucide-react"
import { tunnelHref } from "@/lib/booking-link/tunnel"
import type { LinkServiceCard } from "@/lib/booking-link/view"
import { resolveHighlightLabel } from "@/lib/services/highlight"
import { cn } from "@/lib/utils"
import { ServiceHighlightBadge } from "@/components/service-highlight-badge"
import { BookingLinkIdentity } from "./booking-link-home"

/**
 * L108 — En-tête d'une prestation dans le tunnel : retour à la liste (seul lien,
 * interne au tunnel), identité, titre, prix, durée, lieu, détail repliable.
 */
export function BookingLinkService({
  slug,
  embed,
  name,
  logoSrc,
  service,
  placeLabel,
}: {
  slug: string
  embed?: boolean
  name: string
  logoSrc: string | null
  service: LinkServiceCard
  placeLabel: string | null
}) {
  const hasBadge = resolveHighlightLabel(service.highlightKind, service.highlightLabel) != null
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-4">
      <a
        href={tunnelHref(slug, { embed })}
        className="-ml-1 inline-flex min-h-9 items-center gap-1 rounded-md px-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Toutes les prestations
      </a>
      <div className="mt-3">
        <BookingLinkIdentity name={name} logoSrc={logoSrc} size="sm" />
      </div>
      {hasBadge && (
        <div className="mt-4">
          <ServiceHighlightBadge kind={service.highlightKind} label={service.highlightLabel} className="text-sm" />
        </div>
      )}
      <h1 className={cn(hasBadge ? "mt-2" : "mt-4", "text-balance text-3xl font-bold leading-tight text-foreground")}>{service.name}</h1>
      <p className="mt-1 text-lg font-semibold text-foreground">{service.priceLabel}</p>
      <p className="text-sm text-muted-foreground">{[service.durationLabel, placeLabel].filter(Boolean).join(" · ")}</p>
      {service.description && (
        <details className="group mt-2 text-sm">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground">
            Voir le détail
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="mt-2 whitespace-pre-line leading-relaxed text-foreground">{service.description}</p>
        </details>
      )}
      <div className="mb-6" />
    </div>
  )
}

/** Lieu affiché sur la prestation. */
export function servicePlaceLabel(location: { mobile: boolean; workshop: boolean }): string | null {
  if (location.mobile && location.workshop) return "À votre adresse ou à l'atelier"
  if (location.mobile) return "À votre adresse"
  if (location.workshop) return "À l'atelier"
  return null
}
