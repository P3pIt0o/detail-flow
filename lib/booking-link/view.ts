/**
 * L108 — Données d'affichage PURES de la page du lien (liste des prestations,
 * réseaux, lieu). Partagées par la page publique `/r/<slug>`, le widget et
 * l'aperçu en direct de l'admin.
 */

import type { CategoryRow, PriceMap, ServiceRow, VehicleRow } from "@/components/booking/shared"
import { formatDuration } from "@/lib/format"
import { formatPriceCompact, servicePriceRange } from "@/lib/booking/v2"
import type { Metadata } from "next"
import { splitDescription } from "./includes"
import { toWhatsAppDigits } from "@/lib/phone"
import { resolveServiceImageSrc } from "@/lib/service-image"
import { parseDepositMethods, DEPOSIT_METHOD_LABELS } from "@/lib/booking/types"
import type { DepositChoice } from "@/lib/booking/deposit"
import type { PaymentPlan } from "@/lib/booking/v2"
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
  /** L157 : éléments inclus tirés de la description (✓ / + / lignes). */
  includes: string[]
  /** L157 : mentions « Non compris » écrites dans la description. */
  exclusions: string[]
  /** L157 : plus petit prix (affiché sous « DÈS ») et plus courte durée, lus comme `priceLabel`. */
  priceFrom: string
  durationMin: number
  imageSrc: string | null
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
  slug = "",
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
      ...splitDescription(s.description),
      priceFrom: formatPriceCompact(range.minCents),
      durationMin: range.minDuration,
      imageSrc: slug ? resolveServiceImageSrc(s.image, slug) : null,
    }
  })
}

/** Carte qui porte le prochain créneau : même choix pour le calcul et l'affichage (ordre affiché). */
export function featuredSlotCard<T extends { popular: boolean; durationMin: number }>(cards: T[]): T | undefined {
  return cards.find((c) => c.popular && c.durationMin > 0)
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

/** L157 : pastilles « Se déplace » / « En atelier » selon les lieux proposés. */
export function linkPlaceChips(location: { mobile: boolean; workshop: boolean }): string[] {
  return [location.mobile ? "Se déplace" : null, location.workshop ? "En atelier" : null].filter((x): x is string => x != null)
}

/** « Itinéraire » : adresse d'atelier complète seulement (jamais le domicile d'un detailer mobile). */
export function linkDirectionsHref(workshopAddress: string | null | undefined): string | null {
  const address = workshopAddress?.trim()
  return address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : null
}

// Mobiles de France, Belgique et Suisse (décision de Clément du 08/12).
const WHATSAPP_MOBILE = /^(33[67]\d{8}|324[5-9]\d{7}|417[5-9]\d{7})$/
const DIAL_CODES: Record<string, string> = { BE: "32", CH: "41" }

/**
 * « Écrire » : WhatsApp quand le numéro affiché le permet, sinon e-mail, sinon rien.
 * `country` : pays de l'entreprise, pour un numéro saisi sans indicatif (France par défaut).
 */
export function linkWriteHref(
  phone: string | null | undefined,
  email: string | null | undefined,
  country?: string | null,
): string | null {
  const compact = (phone ?? "").replace(/[\s.\-()/]/g, "").replace(/^00/, "+")
  const dial = DIAL_CODES[country ?? ""]
  const digits = toWhatsAppDigits(dial && /^0\d{8,9}$/.test(compact) ? `+${dial}${compact.slice(1)}` : compact)
  if (digits && WHATSAPP_MOBILE.test(digits)) return `https://wa.me/${digits}`
  const address = email?.trim()
  return address && /^[^\s@?&#%<>"']+@[^\s@?&#%<>"']+\.[^\s@?&#%<>"']+$/.test(address) ? `mailto:${address}` : null
}

export type LinkOption = { id: number; name: string; priceLabel: string }

export function buildLinkOptions(options: Array<{ id: number; name: string; priceCents: number }>): LinkOption[] {
  return options.map((o) => ({ id: o.id, name: o.name, priceLabel: formatPriceCompact(o.priceCents) }))
}

/** Mentions « Non compris » : précédées du nom de la prestation si elles ne valent pas pour toutes. */
export function linkExclusions(cards: Array<{ name: string; exclusions: string[] }>): string[] {
  const out = new Set<string>()
  for (const card of cards) {
    for (const line of card.exclusions) {
      out.add(cards.every((c) => c.exclusions.includes(line)) ? line : `${card.name}. ${line}`)
    }
  }
  return [...out]
}

export type PracticalInfo = { label: string; lines: string[] }

type DayHours = { day: number; open: boolean; from: string | null; to: string | null }

const SHORT_DAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"]
const hourText = (t: string) => {
  const [h, m] = t.split(":")
  return `${Number(h)} h${m && m !== "00" ? ` ${m}` : ""}`
}

/** « Lun – Ven, 9 h – 18 h » : jours consécutifs aux mêmes horaires regroupés. */
export function formatHoursLines(hours: DayHours[]): string[] {
  const groups: Array<{ first: number; last: number; range: string | null }> = []
  for (const h of hours) {
    const range = h.open && h.from && h.to ? `${hourText(h.from)} – ${hourText(h.to)}` : null
    const previous = groups[groups.length - 1]
    if (previous && previous.range === range) previous.last = h.day
    else groups.push({ first: h.day, last: h.day, range })
  }
  return groups
    .filter((g) => g.range)
    .map((g) => `${SHORT_DAYS[g.first]}${g.first === g.last ? "" : ` – ${SHORT_DAYS[g.last]}`}, ${g.range}`)
}

const ONLINE_LABELS: Partial<Record<PaymentPlan, string>> = {
  online_full: "Règlement complet à la réservation",
  online_deposit: "Acompte à la réservation",
  choice: "Acompte ou règlement complet à la réservation",
}

/** « Infos pratiques » : uniquement ce que le detailer a réellement réglé. */
export function linkPracticalInfo(input: {
  mobile: boolean
  city: string | null | undefined
  /** Distance maximale, `null` tant que le detailer n'a pas enregistré son adresse de départ. */
  maxDistanceKm: number | null
  hours: DayHours[]
  paymentPlan: PaymentPlan | null
  depositMethods: string | null | undefined
  /** L185 : choix d'acompte enregistré ; `null` = aucun, les anciennes cases restent lues. */
  depositMode?: DepositChoice | null
  /** L185 : seule sa présence est affichée, jamais le numéro. */
  depositWero?: string
}): PracticalInfo[] {
  const out: PracticalInfo[] = []
  const city = input.city?.trim()
  const km = input.maxDistanceKm
  if (input.mobile && city && km != null && km > 0) {
    out.push({ label: "Zone", lines: [`Jusqu'à ${String(km).replace(".", ",")} km autour de ${city}`] })
  }
  const hours = formatHoursLines(input.hours)
  if (hours.length) out.push({ label: "Horaires", lines: hours })
  const mode = input.depositMode
  // Même règle que `bookingPaymentMode` : « virement » n'encaisse rien en ligne, « aucun » seulement l'intégral.
  const onlineOff = mode === "transfer" || (mode === "none" && input.paymentPlan !== "online_full")
  const online = input.paymentPlan && !onlineOff ? ONLINE_LABELS[input.paymentPlan] : undefined
  if (online) out.push({ label: "Paiement en ligne", lines: [online] })
  if (mode === "transfer") {
    out.push({ label: "Acompte", lines: [input.depositWero?.trim() ? "Virement bancaire, Wero" : "Virement bancaire"] })
  } else if (mode !== "none" && input.paymentPlan === "offline_deposit") {
    const methods = parseDepositMethods(input.depositMethods).filter(
      (m) => m !== DEPOSIT_METHOD_LABELS.stripe && m !== DEPOSIT_METHOD_LABELS.other,
    )
    if (methods.length) out.push({ label: "Acompte", lines: [methods.join(", ")] })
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
