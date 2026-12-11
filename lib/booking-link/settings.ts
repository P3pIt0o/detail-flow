/**
 * L108 — Réglages du lien de réservation (tunnel `/r/<slug>` et widget).
 *
 * Stockés dans `companies.siteContent.bookingLink` (aucune migration). Module PUR,
 * partagé client + serveur : lecture tolérante (jamais d'exception), valeurs par
 * défaut reprises de la fiche de l'entreprise (rien à remplir pour démarrer).
 *
 * Le masquage et l'ordre des prestations ne valent QUE pour l'affichage du lien :
 * ce n'est pas un droit d'accès (la prestation reste réservable sur le site).
 */

export type BookingLinkSettings = {
  /** Pathname Blob PRIVÉ sous `bookingLinkImagePrefix(companyId)` ; null = aucune bannière. */
  bannerUrl: string | null
  /** Pathname Blob PRIVÉ ; null = logo de l'entreprise. */
  logoUrl: string | null
  /** `#rrggbb` ; null = couleur de l'entreprise. */
  primaryColor: string | null
  headerText: string
  showPhone: boolean
  showSocials: boolean
  serviceOrder: number[]
  popularServiceIds: number[]
  hiddenServiceIds: number[]
  confirmationText: string
}

export const BOOKING_LINK_HEADER_MAX = 280
export const BOOKING_LINK_CONFIRMATION_MAX = 600
const MAX_IDS = 200
const HEX_RE = /^#[0-9a-fA-F]{6}$/

export const DEFAULT_BOOKING_LINK_SETTINGS: BookingLinkSettings = Object.freeze({
  bannerUrl: null,
  logoUrl: null,
  primaryColor: null,
  headerText: "",
  showPhone: true,
  showSocials: true,
  serviceOrder: [],
  popularServiceIds: [],
  hiddenServiceIds: [],
  confirmationText: "",
}) as BookingLinkSettings

/** Préfixe Blob privé des images du lien d'une entreprise (le `-` final empêche 1 ↔ 12). */
export function bookingLinkImagePrefix(companyId: number): string {
  return `booking-link/company-${companyId}-`
}

function parseImage(value: unknown, companyId: number): string | null {
  if (typeof value !== "string") return null
  const v = value.trim()
  const prefix = bookingLinkImagePrefix(companyId)
  if (!v.startsWith(prefix) || v.includes("..") || v.includes("\\") || v.length > 300) return null
  return /^[a-zA-Z0-9._/-]+$/.test(v) ? v : null
}

function parseText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : ""
}

function parseIds(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const out: number[] = []
  for (const v of value) {
    if (typeof v === "number" && Number.isInteger(v) && v > 0 && !out.includes(v)) out.push(v)
    if (out.length >= MAX_IDS) break
  }
  return out
}

/** Valeur brute (base ou formulaire) → réglages sûrs pour le tenant `companyId`. */
export function parseBookingLinkSettings(raw: unknown, companyId: number): BookingLinkSettings {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    bannerUrl: parseImage(r.bannerUrl, companyId),
    logoUrl: parseImage(r.logoUrl, companyId),
    primaryColor: typeof r.primaryColor === "string" && HEX_RE.test(r.primaryColor.trim()) ? r.primaryColor.trim() : null,
    headerText: parseText(r.headerText, BOOKING_LINK_HEADER_MAX),
    showPhone: r.showPhone !== false,
    showSocials: r.showSocials !== false,
    serviceOrder: parseIds(r.serviceOrder),
    popularServiceIds: parseIds(r.popularServiceIds),
    hiddenServiceIds: parseIds(r.hiddenServiceIds),
    confirmationText: parseText(r.confirmationText, BOOKING_LINK_CONFIRMATION_MAX),
  }
}

/** Lit `siteContent.bookingLink` d'une entreprise. */
export function readBookingLinkSettings(siteContent: unknown, companyId: number): BookingLinkSettings {
  const sc = siteContent && typeof siteContent === "object" ? (siteContent as Record<string, unknown>) : {}
  return parseBookingLinkSettings(sc.bookingLink, companyId)
}

/** Nouveau `siteContent` avec les réglages du lien, le reste du contenu inchangé. */
export function withBookingLinkSettings(siteContent: unknown, settings: BookingLinkSettings): Record<string, unknown> {
  const sc = siteContent && typeof siteContent === "object" && !Array.isArray(siteContent) ? (siteContent as Record<string, unknown>) : {}
  return { ...sc, bookingLink: settings }
}

export function isServiceOnLink(serviceId: number, settings: BookingLinkSettings): boolean {
  return !settings.hiddenServiceIds.includes(serviceId)
}

/**
 * Prestations affichées sur le lien : masquées retirées, ordre choisi d'abord
 * (les autres gardent leur ordre d'origine à la suite), étiquette « Populaire ».
 */
export function arrangeLinkServices<T extends { id: number }>(
  services: T[],
  settings: BookingLinkSettings,
): Array<T & { popular: boolean }> {
  const visible = services.filter((s) => isServiceOnLink(s.id, settings))
  const rank = (id: number) => {
    const i = settings.serviceOrder.indexOf(id)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  return visible
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s.id) - rank(b.s.id) || a.i - b.i)
    .map(({ s }) => ({ ...s, popular: settings.popularServiceIds.includes(s.id) }))
}

/** `src` public d'une image du lien (servie par slug, jamais par pathname client). */
export function bookingLinkImageSrc(slug: string, kind: "banner" | "logo", version?: string | null): string {
  const v = version ? `&v=${encodeURIComponent(version.slice(-24))}` : ""
  return `/api/booking-link-image?company=${encodeURIComponent(slug)}&kind=${kind}${v}`
}

/** CGV renseignées par le professionnel (vide ou espaces = absentes). */
export function hasCgv(cgv: string | null | undefined): boolean {
  return !!cgv?.trim()
}

export const CGV_MISSING_WARNING =
  "Vos conditions générales de vente ne sont pas renseignées : ajoutez-les pour que vos clients puissent les consulter avant de réserver."
