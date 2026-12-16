import Image from "next/image"
import type { ReactNode } from "react"
import { AtSign, Check, MapPin, MessageCircle, Navigation, Phone, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { BOOKING_POWERED_BY } from "@/lib/brand"
import { tunnelHref } from "@/lib/booking-link/tunnel"
import { summarizeIncludes } from "@/lib/booking-link/includes"
import { resolveHighlightLabel } from "@/lib/services/highlight"
import { ServiceHighlightBadge } from "@/components/service-highlight-badge"
import {
  featuredSlotCard,
  linkExclusions,
  type LinkOption,
  type LinkServiceCard,
  type LinkServiceSection,
  type LinkSocial,
  type PracticalInfo,
} from "@/lib/booking-link/view"
import type { PublicGalleryItem } from "@/lib/public-gallery"
import type { PublicReviews } from "@/lib/booking-link/review-summary.server"
import { BookingLinkGallery } from "@/components/booking-link/booking-link-gallery"
import { BookingLinkReviews } from "@/components/booking-link/booking-link-reviews"
import { BookingLinkFilters } from "@/components/booking-link/booking-link-filters"

/**
 * L108 / L157 — Page d'accueil du lien de réservation (tunnel fermé), une colonne.
 * Aucun menu ni lien vers le site : seules sorties = contact (téléphone, message,
 * itinéraire) et réseaux. Sans état (rendu serveur), réutilisée par le widget et
 * par l'aperçu en direct de l'admin (`preview` : aucun lien actif). Chaque bloc
 * est masqué sans donnée.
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
  /** L157 : pastilles « Se déplace » / « En atelier » (sinon `placeLabel`). */
  placeChips?: string[]
  /** L157 : pastille « Prochain créneau » (élément `<li>`), chargée à part. */
  nextSlotChip?: ReactNode
  /** L157 : texte du bouton de la prestation conseillée (avec le créneau). */
  featuredCta?: ReactNode
  phone: { display: string; raw: string } | null
  directionsHref?: string | null
  writeHref?: string | null
  socials: LinkSocial[]
  sections: LinkServiceSection[]
  options?: LinkOption[]
  /** L157 : réalisations du tenant courant (vide = section masquée). */
  gallery?: PublicGalleryItem[]
  reviews?: PublicReviews | null
  practical?: PracticalInfo[]
}

export function BookingLinkIdentity({ name, logoSrc, size = "lg" }: { name: string; logoSrc: string | null; size?: "lg" | "sm" }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
  return (
    <div className={cn("flex gap-3.5", size === "lg" ? "items-end" : "items-center")}>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary font-bold text-primary-foreground",
          size === "lg" ? "size-[72px] text-xl ring-4 ring-background" : "size-10 text-sm",
        )}
      >
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- route publique de l'image
          <img src={logoSrc} alt="" className="size-full bg-background object-contain" />
        ) : (
          initials
        )}
      </span>
      <span className={cn("font-semibold leading-tight text-foreground", size === "lg" ? "pb-1 text-2xl" : "text-base")}>{name}</span>
    </div>
  )
}

export function BookingLinkFooter() {
  return <p className="mt-10 pb-6 text-center text-xs text-muted-foreground">{BOOKING_POWERED_BY}</p>
}

function IncludesList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-2 text-sm text-foreground">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={3} aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

function Action({ href, label, icon: Icon, primary, external, preview }: {
  href: string
  label: string
  icon: LucideIcon
  primary?: boolean
  external?: boolean
  preview?: boolean
}) {
  const className = cn(
    "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-xs font-bold transition-opacity hover:opacity-90",
    primary ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-primary",
  )
  const content = (
    <>
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </>
  )
  if (preview) return <span className={className}>{content}</span>
  return (
    <a href={href} className={className} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {content}
    </a>
  )
}

function ServiceCard({ service: s, slug, embed, preview, featured, cta }: {
  service: LinkServiceCard
  slug: string
  embed?: boolean
  preview?: boolean
  /** Bouton plein (prestation conseillée, ou toutes quand aucune ne l'est). */
  featured: boolean
  cta: ReactNode
}) {
  const { visible, hidden } = summarizeIncludes(s.includes)
  const hasBadge = resolveHighlightLabel(s.highlightKind, s.highlightLabel) != null
  const ctaClass = cn(
    "mt-4 flex min-h-12 w-full items-center justify-center rounded-xl border px-4 text-center text-base font-bold transition-opacity hover:opacity-90",
    featured ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-primary",
  )
  return (
    <li className={cn("rounded-2xl border bg-card p-4 shadow-sm", s.popular ? "border-primary" : "border-border")}>
      <div className="flex items-start gap-3">
        {s.imageSrc && (
          <Image src={s.imageSrc} alt="" width={56} height={56} unoptimized loading="lazy" className="size-14 shrink-0 rounded-xl object-cover" />
        )}
        <span className="min-w-0 flex-1 break-words text-lg font-bold leading-tight text-foreground">{s.name}</span>
        <span className="shrink-0 text-right text-lg font-bold leading-tight text-foreground">
          <span className="block text-[10px] font-semibold text-muted-foreground">DÈS</span>
          {s.priceFrom}
        </span>
      </div>
      {(hasBadge || s.durationLabel || s.popular) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <ServiceHighlightBadge kind={s.highlightKind} label={s.highlightLabel} className="text-sm" />
          {s.durationLabel && (
            <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{s.durationLabel}</span>
          )}
          {s.popular && (
            <span className="inline-flex rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">Conseillé</span>
          )}
        </div>
      )}
      {s.includes.length > 1 ? (
        <div className="mt-3">
          <IncludesList items={visible} />
          {hidden.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-semibold text-primary">+ {hidden.length} {hidden.length > 1 ? "autres" : "autre"} inclus</summary>
              <div className="mt-2">
                <IncludesList items={hidden} />
              </div>
            </details>
          )}
        </div>
      ) : (
        s.includes[0] && <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">{s.includes[0]}</p>
      )}
      {preview ? (
        <span className={ctaClass}>{cta}</span>
      ) : (
        <a href={tunnelHref(slug, { serviceId: s.id, embed })} className={ctaClass} aria-label={`Réserver : ${s.name}`}>
          {cta}
        </a>
      )}
    </li>
  )
}

export function BookingLinkHome(props: BookingLinkHomeProps) {
  const { slug, embed, preview, name, logoSrc, bannerSrc, headerText, city, placeLabel, placeChips = [] } = props
  const { nextSlotChip, featuredCta, phone, directionsHref, writeHref, socials, sections } = props
  const { options = [], gallery = [], reviews = null, practical = [] } = props
  const chips = placeChips.length > 0 ? placeChips : placeLabel ? [placeLabel] : []
  const cards = sections.flatMap((s) => s.services)
  // Une seule carte porte le créneau : sa durée a servi au calcul.
  const slotCardId = featuredSlotCard(cards)?.id
  const anyPopular = cards.some((c) => c.popular)
  const heading = <h2 className="mb-3 text-xl font-bold text-foreground">Choisissez votre prestation</h2>
  const instagram = socials.find((s) => s.label === "Instagram")
  const otherSocials = socials.filter((s) => s !== instagram)
  const exclusions = linkExclusions(cards)
  const titles = sections.map((s) => s.title).filter((t): t is string => t != null)

  const sectionNodes = sections.map((section, si) => (
    <section key={section.title ?? si} className="mb-5">
      {section.title && <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground">{section.title}</h3>}
      <ul className="flex flex-col gap-3">
        {section.services.map((s) => (
          <ServiceCard
            key={s.id}
            service={s}
            slug={slug}
            embed={embed}
            preview={preview}
            featured={s.popular || !anyPopular}
            cta={s.id === slotCardId && featuredCta ? featuredCta : "Réserver"}
          />
        ))}
      </ul>
    </section>
  ))

  return (
    <div className="mx-auto w-full max-w-xl">
      {/* Couverture : bannière du detailer, sinon dégradé bleu DetailFlow ; fondu vers le fond. */}
      <div className="relative aspect-[2/1] w-full overflow-hidden bg-gradient-to-br from-primary to-primary/60">
        {bannerSrc && (
          <Image src={bannerSrc} alt="" fill sizes="(max-width: 576px) 100vw, 576px" unoptimized priority className="object-cover" />
        )}
        <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-background to-transparent" aria-hidden="true" />
      </div>
      <div className="px-4">
        <div className="relative -mt-10">
          <BookingLinkIdentity name={name} logoSrc={logoSrc} />
        </div>

        {(city || chips.length > 0 || nextSlotChip) && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Lieu et disponibilité">
            {city && (
              <li className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                {city}
              </li>
            )}
            {chips.map((chip) => (
              <li key={chip} className="inline-flex rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                {chip}
              </li>
            ))}
            {nextSlotChip}
          </ul>
        )}
        {headerText && <p className="mt-3 whitespace-pre-line text-pretty text-sm leading-relaxed text-muted-foreground">{headerText}</p>}

        {(phone || directionsHref || instagram || writeHref) && (
          <div className="mt-4 flex gap-2">
            {phone && <Action href={`tel:${phone.raw}`} label="Appeler" icon={Phone} primary preview={preview} />}
            {directionsHref && <Action href={directionsHref} label="Itinéraire" icon={Navigation} external preview={preview} />}
            {instagram && <Action href={instagram.href} label="Instagram" icon={AtSign} external preview={preview} />}
            {writeHref && <Action href={writeHref} label="Écrire" icon={MessageCircle} external preview={preview} />}
          </div>
        )}
        {phone && <p className="mt-1.5 text-center text-xs text-muted-foreground">{phone.display}</p>}
        {otherSocials.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Réseaux sociaux">
            {otherSocials.map((s) => (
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

        <div className="mt-8">
          {sections.length === 0 ? (
            <>
              {heading}
              <p className="rounded-2xl bg-muted p-5 text-sm text-muted-foreground">
                Aucune prestation n&apos;est proposée à la réservation en ligne pour le moment.
              </p>
            </>
          ) : titles.length === sections.length ? (
            <BookingLinkFilters titles={titles} heading={heading}>
              {sectionNodes}
            </BookingLinkFilters>
          ) : (
            <>
              {heading}
              {sectionNodes}
            </>
          )}
        </div>

        {options.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 text-xl font-bold text-foreground">Options à ajouter</h2>
            <ul className="rounded-2xl border border-border bg-card px-4">
              {options.map((o) => (
                <li key={o.id} className="flex justify-between gap-3 border-b border-border py-3 text-sm text-foreground last:border-0">
                  <span className="min-w-0 break-words">{o.name}</span>
                  <span className="shrink-0 font-semibold">{o.priceLabel}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {exclusions.length > 0 && (
          <ul className="mt-4 flex flex-col gap-1 rounded-2xl bg-muted p-4 text-xs text-muted-foreground">
            {exclusions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}

        <BookingLinkGallery items={gallery} />
        <BookingLinkReviews data={reviews} />

        {practical.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 text-xl font-bold text-foreground">Infos pratiques</h2>
            <dl className="rounded-2xl border border-border bg-card px-4">
              {practical.map((info) => (
                <div key={info.label} className="flex justify-between gap-4 border-b border-border py-3 text-sm last:border-0">
                  <dt className="shrink-0 text-muted-foreground">{info.label}</dt>
                  <dd className="min-w-0 text-right text-foreground">
                    {info.lines.map((line) => (
                      <span key={line} className="block">{line}</span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <BookingLinkFooter />
      </div>
    </div>
  )
}
