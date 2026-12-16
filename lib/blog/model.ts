/**
 * L78 (reprise L56) — Blog : logique PURE (aucun import serveur / DB / React).
 * Slug, résumé automatique, validation, préfixe d'images et analyse du Markdown restreint
 * (titres, paragraphes, listes, gras, liens, images). Aucun HTML brut n'est jamais produit.
 */
import { normalizeSlug } from "@/lib/tenant-shared"

/** L187 : « scheduled » = publié automatiquement à `scheduledFor` (articles de la plateforme). */
export const BLOG_STATUSES = ["draft", "scheduled", "published"] as const
export type BlogStatus = (typeof BLOG_STATUSES)[number]
export const isBlogStatus = (v: unknown): v is BlogStatus => BLOG_STATUSES.includes(v as BlogStatus)

/** L187 : visible publiquement = publié, ou programmé dont l'heure est arrivée (avant même le passage du cron). */
export function isPostLive(
  post: { status: string; scheduledFor: Date | null | undefined },
  now: Date,
): boolean {
  if (post.status === "published") return true
  return post.status === "scheduled" && post.scheduledFor != null && post.scheduledFor.getTime() <= now.getTime()
}

/** L187 : bouton de fin d'article sur le blog de la plateforme (inscription existante). */
export const PLATFORM_BLOG_CTA = { label: "Essayer DetailFlow", href: "/demarrer" } as const

export const BLOG_TITLE_MAX = 140
export const BLOG_BODY_MAX = 50_000
export const BLOG_SUMMARY_MAX = 300
export const BLOG_COVER_ALT_MAX = 160
export const BLOG_CITIES_MAX = 200
const AUTO_SUMMARY_MAX = 160

/**
 * Bouton de fin d'article : « Réserver » pour tous les sites (décision L56).
 * Prestation liée → tunnel ouvert sur cette prestation (`/reservation?service={id}`, D6).
 */
export function blogCtaTarget(bookingHref: string, serviceId: number | null | undefined): { label: string; href: string } {
  if (serviceId && Number.isInteger(serviceId) && serviceId > 0) {
    return { label: "Réserver", href: `/reservation?service=${serviceId}` }
  }
  return { label: "Réserver", href: bookingHref }
}

/** Slug d'article depuis le titre (repli « article »). */
export function slugifyTitle(title: string): string {
  return normalizeSlug(title).slice(0, 80).replace(/-+$/g, "") || "article"
}

/** Premier slug libre parmi `base`, `base-2`, `base-3`… (`taken` = slugs déjà pris PAR CE tenant). */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}`
    if (!taken.has(candidate)) return candidate
  }
}

/** Texte brut d'un Markdown restreint (pour résumé / description SEO). */
export function markdownToPlainText(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,3}\s+|[-*]\s+|\d+\.\s+)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

/** Résumé : celui saisi, sinon ~160 premiers caractères du corps (coupés à un mot). */
export function resolveSummary(summary: string | null | undefined, body: string): string {
  const own = (summary ?? "").trim()
  if (own) return own.slice(0, BLOG_SUMMARY_MAX)
  const text = markdownToPlainText(body)
  if (text.length <= AUTO_SUMMARY_MAX) return text
  const cut = text.slice(0, AUTO_SUMMARY_MAX)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/** Villes saisies en texte libre (« Annecy, Seynod ») → liste propre, sans doublon. */
export function parseCities(raw: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (raw ?? "").split(/[,;\n]/)) {
    const city = part.replace(/\s+/g, " ").trim()
    if (!city || seen.has(city.toLowerCase())) continue
    seen.add(city.toLowerCase())
    out.push(city)
  }
  return out
}

/** Publier, dépublier, supprimer : OWNER et ADMIN uniquement (super-admin en mode assistance). EMPLOYEE : brouillons. */
export function canManageBlog(role: string | null | undefined, isSuperAdmin = false): boolean {
  return isSuperAdmin || role === "OWNER" || role === "ADMIN"
}

/** L'adresse est figée dès la première publication (déjà indexée), même si l'article est repassé en brouillon. */
export const isSlugLocked = (publishedAt: Date | string | null | undefined): boolean => publishedAt != null

export const BLOG_MANAGE_DENIED = "Seuls le propriétaire et les administrateurs peuvent publier, dépublier ou supprimer un article."
export const BLOG_EDIT_PUBLISHED_DENIED = "Seuls le propriétaire et les administrateurs peuvent modifier un article publié."
export const BLOG_SLUG_LOCKED = "L'adresse d'un article déjà publié ne peut plus être modifiée."
export const BLOG_SLUG_TAKEN = "Cette adresse est déjà utilisée par un autre article. Choisissez-en une autre."
export const BLOG_EDIT_SCHEDULED_DENIED = "Seuls le propriétaire et les administrateurs peuvent modifier un article programmé."
export const BLOG_SCHEDULED_BODY_REQUIRED = "Un article programmé doit contenir du texte. Annulez la programmation pour le vider."
export const BLOG_SCHEDULED_SLUG_LOCKED = "L'adresse d'un article programmé ne peut pas être modifiée."

const paris = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...options }).format(date)

/** L187 : « 22/12/2026 à 07:00 » (heure de Paris). */
export const parisScheduledLabel = (date: Date) =>
  `${paris(date, { day: "2-digit", month: "2-digit", year: "numeric" })} à ${paris(date, { hour: "2-digit", minute: "2-digit" })}`

/** L187 : « Mardi 1 décembre 2026 » (heure de Paris), pour la liste publique du blog de la plateforme. */
export const parisLongDayLabel = (date: Date) => {
  const label = paris(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** L187 : « mar. 22/12 07:00 » (heure de Paris), pour la liste des articles de la plateforme. */
export const parisDayTimeLabel = (date: Date) =>
  paris(date, { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })

export const BLOG_COVER_ALT_REQUIRED = "Décrivez la photo de couverture (texte lu par Google et les lecteurs d'écran)."
export const BLOG_SERVICE_INVALID = "Prestation liée introuvable."

export type BlogInput = {
  title: string
  summary: string
  body: string
  coverImage: string | null
  coverAlt: string
  cities: string
  serviceId: number | null
}

export type RawBlogInput = {
  slug?: unknown
  title?: unknown
  summary?: unknown
  body?: unknown
  coverImage?: unknown
  coverAlt?: unknown
  cities?: unknown
  serviceId?: unknown
}

/** Identifiant de prestation saisi → entier positif, null (aucune), ou « invalid ». */
export function parseServiceId(raw: unknown): number | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") return null
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN
  return Number.isSafeInteger(n) && n > 0 ? n : "invalid"
}

/**
 * Validation d'une saisie d'article. `companyId` sert à vérifier la propriété de l'image de couverture.
 * La prestation liée est seulement mise en forme ici : son appartenance au tenant est vérifiée en base.
 */
export function validateBlogInput(
  raw: RawBlogInput,
  companyId: number,
): { ok: true; value: BlogInput } | { ok: false; error: string } {
  const title = typeof raw.title === "string" ? raw.title.trim() : ""
  const body = typeof raw.body === "string" ? raw.body : ""
  const summary = typeof raw.summary === "string" ? raw.summary.trim() : ""
  const cover = typeof raw.coverImage === "string" ? raw.coverImage.trim() : ""
  const coverAlt = typeof raw.coverAlt === "string" ? raw.coverAlt.replace(/\s+/g, " ").trim() : ""
  const citiesRaw = typeof raw.cities === "string" ? raw.cities : ""
  const serviceId = parseServiceId(raw.serviceId)
  if (!title) return { ok: false, error: "Le titre est obligatoire." }
  if (title.length > BLOG_TITLE_MAX) return { ok: false, error: `Titre trop long (${BLOG_TITLE_MAX} caractères maximum).` }
  if (body.length > BLOG_BODY_MAX) return { ok: false, error: "Article trop long." }
  if (summary.length > BLOG_SUMMARY_MAX) return { ok: false, error: `Résumé trop long (${BLOG_SUMMARY_MAX} caractères maximum).` }
  if (cover && !isOwnBlogImage(cover, companyId)) return { ok: false, error: "Image de couverture non autorisée." }
  if (cover && !coverAlt) return { ok: false, error: BLOG_COVER_ALT_REQUIRED }
  if (coverAlt.length > BLOG_COVER_ALT_MAX) {
    return { ok: false, error: `Description de la photo trop longue (${BLOG_COVER_ALT_MAX} caractères maximum).` }
  }
  const cities = parseCities(citiesRaw).join(", ")
  if (cities.length > BLOG_CITIES_MAX) return { ok: false, error: `Villes trop longues (${BLOG_CITIES_MAX} caractères maximum).` }
  if (serviceId === "invalid") return { ok: false, error: BLOG_SERVICE_INVALID }
  return {
    ok: true,
    value: { title, summary, body, coverImage: cover || null, coverAlt: cover ? coverAlt : "", cities, serviceId },
  }
}

/** Préfixe Blob imposé aux images d'un tenant. */
export const blogImagePrefix = (companyId: number) => `blog/company-${companyId}-`

/** Vrai si `pathname` est une image Blob de CE tenant (jamais celle d'un autre). */
export function isOwnBlogImage(pathname: string, companyId: number): boolean {
  return pathname.startsWith(blogImagePrefix(companyId)) && !pathname.includes("..") && !/[\s?#\\]/.test(pathname)
}

/** URL servie d'une image Blob du blog (le contrôle d'appartenance se fait dans /api/blog-image). */
export const blogImageSrc = (companySlug: string, pathname: string) =>
  `/api/blog-image?company=${encodeURIComponent(companySlug)}&p=${encodeURIComponent(pathname)}`

/* ------------------------------ Markdown --------------------------------- */

export type InlineNode =
  | { t: "text"; v: string }
  | { t: "bold"; v: string }
  | { t: "link"; v: string; href: string }

export type BlockNode =
  | { t: "h"; level: 2 | 3 | 4; inline: InlineNode[] }
  | { t: "p"; inline: InlineNode[] }
  | { t: "ul" | "ol"; items: InlineNode[][] }
  | { t: "img"; alt: string; src: string }

/** Lien autorisé : http(s), mailto, tel ou chemin relatif au site. Sinon null (rendu en texte). */
export function safeHref(href: string): string | null {
  const h = href.trim()
  if (/^(https?:\/\/|mailto:|tel:)/i.test(h)) return h
  if (h.startsWith("/") && !h.startsWith("//")) return h
  return null
}

export function parseInline(src: string): InlineNode[] {
  const out: InlineNode[] = []
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push({ t: "text", v: src.slice(last, m.index) })
    if (m[1] !== undefined) out.push({ t: "bold", v: m[1] })
    else {
      const href = safeHref(m[3])
      out.push(href ? { t: "link", v: m[2], href } : { t: "text", v: m[2] })
    }
    last = m.index + m[0].length
  }
  if (last < src.length) out.push({ t: "text", v: src.slice(last) })
  return out
}

/** `#` = h2 (le titre de l'article est le seul h1), `##` = h3, `###` = h4. */
export function parseMarkdown(md: string): BlockNode[] {
  const blocks: BlockNode[] = []
  let para: string[] = []
  let list: { t: "ul" | "ol"; items: InlineNode[][] } | null = null
  const flushPara = () => {
    if (para.length) blocks.push({ t: "p", inline: parseInline(para.join(" ")) })
    para = []
  }
  const flushList = () => {
    if (list) blocks.push(list)
    list = null
  }
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim()
    if (!line) {
      flushPara()
      flushList()
      continue
    }
    const h = /^(#{1,3})\s+(.+)$/.exec(line)
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line)
    const li = /^([-*]|\d+\.)\s+(.+)$/.exec(line)
    if (h) {
      flushPara()
      flushList()
      blocks.push({ t: "h", level: (h[1].length + 1) as 2 | 3 | 4, inline: parseInline(h[2]) })
    } else if (img) {
      flushPara()
      flushList()
      blocks.push({ t: "img", alt: img[1], src: img[2] })
    } else if (li) {
      flushPara()
      const kind = /^\d/.test(li[1]) ? "ol" : "ul"
      if (list && list.t !== kind) flushList()
      list ??= { t: kind, items: [] }
      list.items.push(parseInline(li[2]))
    } else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return blocks
}
