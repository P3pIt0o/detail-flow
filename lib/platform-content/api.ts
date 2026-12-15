/**
 * L187 — API de l'outil de contenu de DetailFlow (PC de Clément) : `POST/GET /api/platform/content`.
 * Accès par secret (`Authorization: Bearer PLATFORM_CONTENT_API_SECRET`, comparaison à temps constant).
 * FERMÉ PAR DÉFAUT : secret absent ou trop court = route inexistante (404). Les articles sont écrits UNIQUEMENT
 * sous `PLATFORM_BLOG_COMPANY_ID` (variable d'environnement, jamais lue dans la requête).
 */
import "server-only"
import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { normalizeSlug } from "@/lib/tenant-shared"
import { slugifyTitle, validateBlogInput } from "@/lib/blog/model"
import { listPlatformPosts, platformBlogCompanyId, savePlatformPost } from "@/lib/blog/platform"
import { listWeeklyNews, saveWeeklyNews } from "@/lib/newsletter/store"
import { validateWeeklyNews } from "@/lib/platform-content/weekly-news"

export const PLATFORM_CONTENT_SECRET_MIN = 32
export const PLATFORM_CONTENT_BODY_MAX = 120_000
const CATEGORY_MAX = 60
const SLUG_MAX = 80

/** Secret configuré (32 caractères minimum) ; null = route désactivée. */
export function platformContentSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const secret = env.PLATFORM_CONTENT_API_SECRET?.trim() ?? ""
  return secret.length >= PLATFORM_CONTENT_SECRET_MIN ? secret : null
}

const json = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status })

/** null = accès autorisé ; sinon la réponse de refus (404 si la route est désactivée, 401 si le secret est faux). */
export function rejectUnauthorizedContent(request: Request, env: NodeJS.ProcessEnv = process.env): NextResponse | null {
  const secret = platformContentSecret(env)
  if (!secret) return json(404, { error: "Introuvable." })
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(request.headers.get("authorization") ?? "")
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return json(401, { error: "Non autorisé." })
  return null
}

const TZ_SUFFIX = /(Z|[+-]\d{2}:?\d{2})$/i

/** Date ISO avec fuseau explicite (« 2026-12-22T07:00:00+01:00 ») : une heure sans fuseau serait ambiguë. */
export function parseScheduledFor(raw: unknown): Date | null {
  if (typeof raw !== "string") return null
  const v = raw.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?/.test(v) || !TZ_SUFFIX.test(v)) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

async function readJson(request: Request): Promise<Record<string, unknown> | NextResponse> {
  const text = await request.text()
  if (text.length > PLATFORM_CONTENT_BODY_MAX) return json(413, { error: "Corps trop volumineux." })
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "Corps JSON invalide." })
    return parsed as Record<string, unknown>
  } catch {
    return json(400, { error: "Corps JSON invalide." })
  }
}

export async function handlePlatformContentPost(request: Request, now: Date = new Date()): Promise<NextResponse> {
  const denied = rejectUnauthorizedContent(request)
  if (denied) return denied
  const body = await readJson(request)
  if (body instanceof NextResponse) return body

  try {
    if (body.type === "weekly_news") {
      const checked = validateWeeklyNews(body, now)
      if (!checked.ok) return json(400, { error: checked.error })
      const saved = await saveWeeklyNews(checked.value, "api")
      if (saved.kind === "sent") return json(409, { error: "L'actu de cette semaine est déjà partie dans un ticket.", week: checked.value.week })
      if (saved.kind === "ticket_gone") return json(409, { error: "Le ticket de cette semaine est déjà parti : visez la semaine suivante.", week: checked.value.week })
      if (saved.kind === "retired") return json(409, { error: "L'actu de cette semaine a été retirée par l'équipe.", week: checked.value.week })
      return json(200, { ok: true, type: "weekly_news", week: checked.value.week, status: "prete", replaced: saved.kind === "replaced" })
    }

    if (body.type === "blog_post") {
      const companyId = platformBlogCompanyId()
      if (!companyId) return json(503, { error: "Blog de la plateforme non configuré." })
      const checked = validateBlogInput(
        { title: body.title, summary: body.summary, body: body.body, coverImage: body.coverUrl, coverAlt: body.coverAlt },
        companyId,
      )
      if (!checked.ok) return json(400, { error: checked.error })
      const { title, summary, body: markdown, coverImage, coverAlt } = checked.value
      if (!summary) return json(400, { error: "Le résumé est obligatoire." })
      if (!markdown.trim()) return json(400, { error: "Le texte de l'article est obligatoire." })
      const category = typeof body.category === "string" ? body.category.replace(/\s+/g, " ").trim() : ""
      if (!category || category.length > CATEGORY_MAX) return json(400, { error: "Catégorie invalide." })
      const scheduledFor = parseScheduledFor(body.scheduledFor)
      if (!scheduledFor) return json(400, { error: "Date de publication invalide (format ISO avec fuseau, par exemple 2026-12-22T07:00:00+01:00)." })
      let slug = slugifyTitle(title)
      if (body.slug !== undefined && body.slug !== null && body.slug !== "") {
        const wanted = typeof body.slug === "string" ? body.slug.trim() : ""
        if (!wanted || wanted !== normalizeSlug(wanted) || wanted.length > SLUG_MAX) return json(400, { error: "Adresse (slug) invalide." })
        slug = wanted
      }
      const saved = await savePlatformPost({ slug, title, summary, body: markdown, category, coverImage, coverAlt, scheduledFor }, now)
      if (saved.kind === "withdrawn") return json(409, { error: "Article dépublié par l'équipe : l'outil ne peut plus le reprogrammer.", slug: saved.slug })
      if (saved.kind === "unavailable") return json(503, { error: "Blog de la plateforme non configuré." })
      if (saved.kind === "published") return json(409, { error: "Article déjà publié : il n'est plus modifiable.", slug: saved.slug })
      return json(200, {
        ok: true,
        type: "blog_post",
        slug: saved.slug,
        status: "scheduled",
        scheduledFor: scheduledFor.toISOString(),
        replaced: saved.kind === "updated",
      })
    }
  } catch (error) {
    console.error("[platform-content] écriture en échec", { code: (error as { code?: string })?.code ?? "unknown" })
    return json(500, { error: "Erreur interne." })
  }
  return json(400, { error: "Type inconnu (weekly_news ou blog_post)." })
}

export async function handlePlatformContentGet(request: Request): Promise<NextResponse> {
  const denied = rejectUnauthorizedContent(request)
  if (denied) return denied
  const type = new URL(request.url).searchParams.get("type")
  try {
    if (type === "blog_post") {
      const posts = await listPlatformPosts()
      return json(200, {
        ok: true,
        posts: posts.map((p) => ({
          title: p.title,
          slug: p.slug,
          status: p.status,
          scheduledFor: p.scheduledFor?.toISOString() ?? null,
          publishedAt: p.publishedAt?.toISOString() ?? null,
        })),
      })
    }
    if (type === "weekly_news") {
      const news = await listWeeklyNews()
      return json(200, { ok: true, news: news.map((n) => ({ week: n.week, title: n.title, status: n.status })) })
    }
  } catch (error) {
    console.error("[platform-content] lecture en échec", { code: (error as { code?: string })?.code ?? "unknown" })
    return json(500, { error: "Erreur interne." })
  }
  return json(400, { error: "Type inconnu (weekly_news ou blog_post)." })
}
