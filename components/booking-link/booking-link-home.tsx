import { MapPin, Phone } from "lucide-react"
import { cn } from "@/lib/utils"
import { BOOKING_POWERED_BY } from "@/lib/brand"
import { tunnelHref } from "@/lib/booking-link/tunnel"
import type { LinkServiceSection, LinkSocial } from "@/lib/booking-link/view"

/**
 * L108 — Page d'accueil du lien de réservation (tunnel fermé), une colonne.
 * Aucun menu ni lien vers le site : seules sorties = réseaux (nouvel onglet) et
 * téléphone. Sans état (rendu serveur), réutilisée par le widget et par l'aperçu
 * en direct de l'admin (`preview` : aucun lien actif).
 */
export type BookingLinkHomeProps = {
  slug: string
  embed?: boolean
  preview?: boolean
  name: string
  logoSrc: string | null
  bannerSrc: string | null
  headerText: string
  city: string | null
  placeLabel: string | null
  phone: { display: string; raw: string } | null
  socials: LinkSocial[]
  sections: LinkServiceSection[]
}

export function BookingLinkIdentity({ name, logoSrc, size = "lg" }: { name: string; logoSrc: string | null; size?: "lg" | "sm" }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
  return (
    <div className="flex items-center gap-3.5">
      <span
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-foreground font-bold text-background",
          size === "lg" ? "size-[72px] text-xl" : "size-10 text-sm",
        )}
      >
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- route publique de l'image
          <img src={logoSrc} alt="" className="size-full bg-background object-contain" />
        ) : (
          initials
        )}
      </span>
      <span className={cn("font-semibold leading-tight text-foreground", size === "lg" ? "text-2xl" : "text-base")}>{name}</span>
    </div>
  )
}

export function BookingLinkFooter() {
  return <p className="mt-10 pb-6 text-center text-xs text-muted-foreground">{BOOKING_POWERED_BY}</p>
}

export function BookingLinkHome(props: BookingLinkHomeProps) {
  const { slug, embed, preview, name, logoSrc, bannerSrc, headerText, city, placeLabel, phone, socials, sections } = props
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-4">
      {bannerSrc && (
        <div className="overflow-hidden rounded-2xl bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element -- route publique de l'image */}
          <img src={bannerSrc} alt="" className="aspect-[3/1] w-full object-cover" />
        </div>
      )}
      <div className="mt-4">
        <BookingLinkIdentity name={name} logoSrc={logoSrc} />
      </div>
      {headerText && <p className="mt-3 whitespace-pre-line text-pretty text-sm leading-relaxed text-muted-foreground">{headerText}</p>}

      <ul className="mt-4 flex flex-col gap-1.5 text-sm text-foreground">
        {(city || placeLabel) && (
          <li className="flex items-center gap-2">
            <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {city && <strong className="font-semibold">{city}</strong>}
              {city && placeLabel && " · "}
              {placeLabel}
            </span>
          </li>
        )}
        {phone && (
          <li className="flex items-center gap-2">
            <Phone className="size-4 shrink-0 text-primary" aria-hidden="true" />
            {preview ? (
              <strong className="font-semibold">{phone.display}</strong>
            ) : (
              <a href={`tel:${phone.raw}`} className="font-semibold underline-offset-2 hover:underline">
                {phone.display}
              </a>
            )}
          </li>
        )}
      </ul>
      {socials.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Réseaux sociaux">
          {socials.map((s) => (
            <li key={s.label}>
              {preview ? (
                <span className="inline-flex rounded-full border border-border px-3 py-1 text-xs font-medium text-foreground">{s.label}</span>
              ) : (
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex rounded-full border border-border px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  {s.label}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-3 mt-8 text-xl font-bold text-foreground">Prestations et tarifs</h2>
      {sections.length === 0 ? (
        <p className="rounded-2xl bg-muted p-5 text-sm text-muted-foreground">
          Aucune prestation n&apos;est proposée à la réservation en ligne pour le moment.
        </p>
      ) : (
        sections.map((section, si) => (
          <section key={section.title ?? si} className="mb-5">
            {section.title && <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground">{section.title}</h3>}
            <ul className="flex flex-col gap-1 rounded-2xl bg-muted p-1.5">
              {section.services.map((s) => {
                const cta = cn(
                  "inline-flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-opacity hover:opacity-90",
                  s.popular ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground",
                )
                return (
                  <li key={s.id} className={cn("rounded-xl p-3.5", s.popular && "bg-background shadow-sm")}>
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-semibold text-foreground">{s.name}</span>
                      <span className="shrink-0 font-semibold text-foreground">{s.priceLabel}</span>
                    </div>
                    {s.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{s.description}</p>}
                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        {s.durationLabel}
                        {s.popular && (
                          <>
                            {s.durationLabel && " · "}
                            <span className="font-semibold text-primary">Populaire</span>
                          </>
                        )}
                      </span>
                      {preview ? (
                        <span className={cta}>Réserver</span>
                      ) : (
                        <a href={tunnelHref(slug, { serviceId: s.id, embed })} className={cta} aria-label={`Réserver : ${s.name}`}>
                          Réserver
                        </a>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
      <BookingLinkFooter />
    </div>
  )
}
