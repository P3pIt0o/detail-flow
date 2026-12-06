/**
 * L108 — Données d'affichage PURES de la page du lien (liste des prestations,
 * réseaux, lieu). Partagées par la page publique `/r/<slug>`, le widget et
 * l'aperçu en direct de l'admin.
 */

import type { CategoryRow, PriceMap, ServiceRow, VehicleRow } from "@/components/booking/shared"
import { formatDuration } from "@/lib/format"
import { formatPriceCompact, servicePriceRange } from "@/lib/booking/v2"
import type { Metadata } from "next"
import { arrangeLinkServices, bookingLinkImageSrc, type BookingLinkSettings } from "./settings"

/**
 * Métadonnées de `/r/<slug>` au nom de l'entreprise. Chaque champ hérité du layout
 * racine (DetailFlow) est remplacé, y compris quand il n'y a aucune image.
 */
export function bookingLinkMetadata(input: {
  slug: string
  name: string
  city: string | null | undefined
  hasLogo: boolean
  settings: BookingLinkSettings
  /** `bookingLinkUrl` : absolue en production. */
  url: string
}): Metadata {
  const { slug, name, settings, url } = input
  const origin = url.startsWith("https://") ? new URL(url).origin : ""
  const logo = settings.logoUrl
    ? `${origin}${bookingLinkImageSrc(slug, "logo", settings.logoUrl)}`
    : input.hasLogo
      ? `${origin}/api/company-logo?company=${encodeURIComponent(slug)}`
      : null
  const banner = settings.bannerUrl ? `${origin}${bookingLinkImageSrc(slug, "banner", settings.bannerUrl)}` : null
  const image = banner ?? logo
  const images = image ? [image] : []
  const city = input.city?.trim()
  const title = `Réserver chez ${name}`
  const description = settings.headerText || `Réservez en ligne chez ${name}${city ? ` à ${city}` : ""}.`
  return {
    title: { absolute: title },
    description,
    keywords: [],
    applicationName: name,
    authors: [{ name }],
    creator: name,
    alternates: { canonical: url },
    manifest: null,
    appleWebApp: { title: name },
    ...(logo ? { icons: { icon: logo, apple: logo } } : {}),
    openGraph: { type: "website", locale: "fr_FR", url, siteName: name, title, description, images },
    twitter: { card: banner ? "summary_large_image" : "summary", title, description, images },
    robots: { index: false, follow: false },
  }
}

export type LinkServiceCard = {
  id: number
  name: string
  priceLabel: string
  description: string | null
  durationLabel: string | null
  popular: boolean
}

export type LinkServiceSection = { title: string | null; services: LinkServiceCard[] }

export type LinkSocial = { label: string; href: string }

const SOCIAL_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X",
  twitter: "X",
}

/** Cartes des prestations visibles sur le lien, dans l'ordre choisi. */
export function buildLinkServiceCards(
  services: ServiceRow[],
  vehicleTypes: VehicleRow[],
  priceMap: PriceMap,
  settings: BookingLinkSettings,
): Array<LinkServiceCard & { categoryId: number | null }> {
  return arrangeLinkServices(services, settings).map((s) => {
    const range = servicePriceRange(s, vehicleTypes, services, priceMap)
    const priceLabel =
      range.minCents === range.maxCents ? formatPriceCompact(range.minCents) : `dès ${formatPriceCompact(range.minCents)}`
    return {
      id: s.id,
      categoryId: s.categoryId,
      name: s.name,
      priceLabel,
      description: s.description?.trim() || null,
      durationLabel: range.minDuration > 0 ? formatDuration(range.minDuration) : null,
      popular: s.popular,
    }
  })
}

/** Regroupement par catégorie si le detailer en a ; sinon une seule liste. */
export function groupLinkServices(
  cards: Array<LinkServiceCard & { categoryId: number | null }>,
  categories: CategoryRow[],
): LinkServiceSection[] {
  const strip = ({ categoryId: _c, ...card }: LinkServiceCard & { categoryId: number | null }): LinkServiceCard => card
  const known = new Set(categories.map((c) => c.id))
  if (!cards.some((c) => c.categoryId != null && known.has(c.categoryId))) {
    return cards.length ? [{ title: null, services: cards.map(strip) }] : []
  }
  const sections: LinkServiceSection[] = []
  for (const cat of categories) {
    const list = cards.filter((c) => c.categoryId === cat.id)
    if (list.length) sections.push({ title: cat.name, services: list.map(strip) })
  }
  const rest = cards.filter((c) => c.categoryId == null || !known.has(c.categoryId))
  if (rest.length) sections.push({ title: "Autres prestations", services: rest.map(strip) })
  return sections
}

/** Réseaux affichables : https uniquement, libellés connus. */
export function linkSocials(socialLinks: unknown): LinkSocial[] {
  if (!socialLinks || typeof socialLinks !== "object") return []
  const out: LinkSocial[] = []
  for (const [key, value] of Object.entries(socialLinks as Record<string, unknown>)) {
    const label = SOCIAL_LABELS[key.toLowerCase()]
    if (!label || typeof value !== "string") continue
    const href = value.trim()
    if (/^https:\/\/[^\s"'<>]+$/i.test(href)) out.push({ label, href })
  }
  return out
}

/** « On se déplace » / « En atelier » selon les lieux proposés. */
export function linkPlaceLabel(location: { mobile: boolean; workshop: boolean }): string | null {
  if (location.mobile && location.workshop) return "On se déplace ou en atelier"
  if (location.mobile) return "On se déplace"
  if (location.workshop) return "En atelier"
  return null
}
