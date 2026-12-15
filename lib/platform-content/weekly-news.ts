/**
 * L187 — « L'actu du detailing » : logique PURE (aucun import serveur / DB).
 * Semaine ISO, validation de la saisie (API de l'outil de contenu et super-admin) et lignes figées du Ticket.
 */
import type { NewsletterItem } from "@/lib/newsletter/template"

export const WEEKLY_NEWS_STATUSES = ["prete", "retiree", "envoyee"] as const
export type WeeklyNewsStatus = (typeof WEEKLY_NEWS_STATUSES)[number]

export const NEWS_TITLE_MAX = 140
export const NEWS_SUMMARY_MAX = 600
export const NEWS_SOURCE_MAX = 80
export const NEWS_URL_MAX = 500
export const NEWS_TOOL_NAME_MAX = 80
export const NEWS_TOOL_TEXT_MAX = 200

export type WeeklyNewsInput = {
  week: string
  title: string
  summary: string
  sourceName: string
  sourceUrl: string
  tool: { name: string; text: string; url: string } | null
}

export type WeeklyNewsRecord = WeeklyNewsInput & { id: number; status: WeeklyNewsStatus }

const WEEK_KEY = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/

export const isWeekKey = (v: unknown): v is string => typeof v === "string" && WEEK_KEY.test(v)

/** Semaine ISO 8601 (« 2026-W51 ») d'un jour « AAAA-MM-JJ » (calendrier, sans fuseau). */
export function isoWeekKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  const weekday = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - weekday) // jeudi de la semaine
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

/** Jour « AAAA-MM-JJ » à Paris. */
export function parisDayKey(now: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day}`
}

/** Semaine ISO courante (jour de Paris). */
export const currentWeekKey = (now: Date): string => isoWeekKey(parisDayKey(now))

/** Semaine suivante (pour le formulaire du super-admin). */
export function nextWeekKey(now: Date): string {
  const [y, m, d] = parisDayKey(now).split("-").map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 7))
  return isoWeekKey(next.toISOString().slice(0, 10))
}

const oneLine = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")

/** Lien externe autorisé : http(s) seulement, sans espace, longueur bornée. */
export function safeExternalUrl(raw: unknown): string | null {
  const v = typeof raw === "string" ? raw.trim() : ""
  if (!v || v.length > NEWS_URL_MAX || /\s/.test(v)) return null
  try {
    const u = new URL(v)
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null
  } catch {
    return null
  }
}

export type RawWeeklyNews = {
  week?: unknown
  title?: unknown
  summary?: unknown
  sourceName?: unknown
  sourceUrl?: unknown
  tool?: unknown
}

/** Validation d'une actu. Une semaine passée est refusée (`now` = instant courant). */
export function validateWeeklyNews(
  raw: RawWeeklyNews,
  now: Date,
): { ok: true; value: WeeklyNewsInput } | { ok: false; error: string } {
  if (!isWeekKey(raw.week)) return { ok: false, error: "Semaine invalide (format AAAA-Www, par exemple 2026-W51)." }
  if (raw.week < currentWeekKey(now)) return { ok: false, error: "Cette semaine est déjà passée." }
  const title = oneLine(raw.title)
  const summary = oneLine(raw.summary)
  const sourceName = oneLine(raw.sourceName)
  const sourceUrl = safeExternalUrl(raw.sourceUrl)
  if (!title) return { ok: false, error: "Le titre est obligatoire." }
  if (title.length > NEWS_TITLE_MAX) return { ok: false, error: `Titre trop long (${NEWS_TITLE_MAX} caractères maximum).` }
  if (!summary) return { ok: false, error: "Le résumé est obligatoire." }
  if (summary.length > NEWS_SUMMARY_MAX) return { ok: false, error: `Résumé trop long (${NEWS_SUMMARY_MAX} caractères maximum).` }
  if (!sourceName) return { ok: false, error: "Le nom de la source est obligatoire." }
  if (sourceName.length > NEWS_SOURCE_MAX) return { ok: false, error: `Nom de la source trop long (${NEWS_SOURCE_MAX} caractères maximum).` }
  if (!sourceUrl) return { ok: false, error: "Le lien de la source doit être une adresse http(s) valide." }

  let tool: WeeklyNewsInput["tool"] = null
  if (raw.tool !== undefined && raw.tool !== null) {
    if (typeof raw.tool !== "object" || Array.isArray(raw.tool)) return { ok: false, error: "Nouvel outil invalide." }
    const t = raw.tool as Record<string, unknown>
    const name = oneLine(t.name)
    const text = oneLine(t.text)
    const url = safeExternalUrl(t.url)
    if (!name || !text || !url) return { ok: false, error: "Nouvel outil : nom, phrase et lien http(s) sont obligatoires." }
    if (name.length > NEWS_TOOL_NAME_MAX) return { ok: false, error: `Nom de l'outil trop long (${NEWS_TOOL_NAME_MAX} caractères maximum).` }
    if (text.length > NEWS_TOOL_TEXT_MAX) return { ok: false, error: `Phrase de l'outil trop longue (${NEWS_TOOL_TEXT_MAX} caractères maximum).` }
    tool = { name, text, url }
  }
  return { ok: true, value: { week: raw.week, title, summary, sourceName, sourceUrl, tool } }
}

/** Ligne figée du Ticket pour l'actu (et son encadré « NOUVEL OUTIL » facultatif). */
export function weeklyNewsToItem(n: Pick<WeeklyNewsInput, "title" | "summary" | "sourceName" | "sourceUrl" | "tool">): NewsletterItem {
  return {
    block: "news",
    title: n.title,
    body: n.summary,
    sourceName: n.sourceName,
    href: n.sourceUrl,
    ...(n.tool ? { toolName: n.tool.name, toolText: n.tool.text, toolHref: n.tool.url } : {}),
  }
}

/** Ligne figée « SUR LE BLOG » : le lien est un chemin du site (jamais une adresse externe). */
export function blogToItem(post: { title: string; slug: string }): NewsletterItem {
  return { block: "blog", title: post.title, body: "", href: `/blog/${post.slug}` }
}

/** Un article est « de la semaine » s'il a été publié dans les 7 derniers jours. */
export const BLOG_RECENT_DAYS = 7
