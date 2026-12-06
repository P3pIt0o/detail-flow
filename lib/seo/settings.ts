/**
 * L78 — Réglages « Référencement » : logique PURE (aucun import serveur / DB / React).
 * Validation du code Google Search Console, du lien de la fiche Google, du titre et de la
 * description de l'accueil ; titre par défaut « Detailing à {ville} — {entreprise} » (D5).
 */

/** Longueurs conseillées (compteurs de l'aperçu Google). */
export const SEO_TITLE_ADVISED = 60
export const SEO_DESCRIPTION_ADVISED = 155
/** Longueurs maximales acceptées à l'enregistrement. */
export const SEO_TITLE_MAX = 90
export const SEO_DESCRIPTION_MAX = 300

export type SeoSettings = {
  homeTitle: string
  homeDescription: string
  googleSiteVerification: string
  googleBusinessUrl: string
}

export const EMPTY_SEO_SETTINGS: SeoSettings = {
  homeTitle: "",
  homeDescription: "",
  googleSiteVerification: "",
  googleBusinessUrl: "",
}

/** Titre par défaut d'un site standard : « Detailing à {ville} — {entreprise} », nom seul sans ville. */
export function defaultHomeTitle(companyName: string, city: string | null | undefined): string {
  const name = companyName.trim()
  const c = (city ?? "").trim()
  return c ? `Detailing à ${c} — ${name}` : name
}

const VERIFICATION_TOKEN = /^[A-Za-z0-9_-]{10,100}$/

/**
 * Code Search Console : accepte le code seul ou la balise complète
 * `<meta name="google-site-verification" content="…" />`. Renvoie le code nettoyé,
 * "" si vide, ou null si invalide.
 */
export function parseGoogleSiteVerification(raw: string): string | null {
  const v = raw.trim()
  if (!v) return ""
  const fromTag = /content\s*=\s*["']([^"']+)["']/i.exec(v)
  if (/<|>/.test(v) && !fromTag) return null
  if (fromTag && !/google-site-verification/i.test(v)) return null
  const token = (fromTag ? fromTag[1] : v).trim()
  return VERIFICATION_TOKEN.test(token) ? token : null
}

/** Domaines acceptés pour le lien de la fiche d'établissement Google. */
const GOOGLE_BUSINESS_HOSTS = new Set([
  "g.page",
  "maps.app.goo.gl",
  "goo.gl",
  "share.google",
  "g.co",
  "business.google.com",
  "maps.google.com",
  "maps.google.fr",
  "google.com",
  "www.google.com",
  "google.fr",
  "www.google.fr",
])

/** Lien de fiche Google : https uniquement, domaine Google. Renvoie l'URL nettoyée, "" si vide, ou null si refusé. */
export function parseGoogleBusinessUrl(raw: string): string | null {
  const v = raw.trim()
  if (!v) return ""
  let url: URL
  try {
    url = new URL(v)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  if (!GOOGLE_BUSINESS_HOSTS.has(host)) return null
  // google.com / google.fr : seulement les pages Maps (pas une recherche ni une autre page).
  if ((host.endsWith("google.com") || host.endsWith("google.fr")) && !host.startsWith("maps.") && !host.startsWith("business.")) {
    if (!url.pathname.startsWith("/maps")) return null
  }
  if (host === "goo.gl" && !url.pathname.startsWith("/maps")) return null
  return url.toString()
}

const cleanText = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")

/** Validation complète d'une saisie. */
export function validateSeoSettings(raw: {
  homeTitle?: unknown
  homeDescription?: unknown
  googleSiteVerification?: unknown
  googleBusinessUrl?: unknown
}): { ok: true; value: SeoSettings } | { ok: false; error: string } {
  const homeTitle = cleanText(raw.homeTitle)
  const homeDescription = cleanText(raw.homeDescription)
  if (homeTitle.length > SEO_TITLE_MAX) return { ok: false, error: `Titre trop long (${SEO_TITLE_MAX} caractères maximum).` }
  if (homeDescription.length > SEO_DESCRIPTION_MAX) {
    return { ok: false, error: `Description trop longue (${SEO_DESCRIPTION_MAX} caractères maximum).` }
  }
  const verification = parseGoogleSiteVerification(typeof raw.googleSiteVerification === "string" ? raw.googleSiteVerification : "")
  if (verification === null) {
    return { ok: false, error: "Code Google Search Console invalide : collez le code ou la balise fournie par Google." }
  }
  const business = parseGoogleBusinessUrl(typeof raw.googleBusinessUrl === "string" ? raw.googleBusinessUrl : "")
  if (business === null) {
    return { ok: false, error: "Lien de fiche Google invalide : utilisez le lien « Partager » de votre fiche (https, Google)." }
  }
  return { ok: true, value: { homeTitle, homeDescription, googleSiteVerification: verification, googleBusinessUrl: business } }
}

/** Enregistrer les réglages : propriétaire et administrateurs (super-admin en assistance). */
export function canManageSeo(role: string | null | undefined, isSuperAdmin = false): boolean {
  return isSuperAdmin || role === "OWNER" || role === "ADMIN"
}
