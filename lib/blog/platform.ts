/**
 * L187 — Blog de la PLATEFORME (detailflow.fr/blog) : accès aux données (serveur).
 * Les articles sont ceux de l'entreprise `PLATFORM_BLOG_COMPANY_ID` (variable d'environnement, jamais fournie par
 * un client). Toute requête filtre par cet identifiant : les blogs des detailers (`lib/blog/server.ts`) ne changent
 * pas, et aucun article de detailer ne peut apparaître ici (isolation structurelle).
 * Les lectures PUBLIQUES tolèrent l'absence de colonne / table (migration en retard → aucun 500).
 */
import "server-only"
import { and, desc, eq, isNull, lte, ne, or, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { blogPosts, companies } from "@/lib/db/schema"
import { isOwnBlogImage, isPostLive } from "@/lib/blog/model"
import { BLOG_RECENT_DAYS } from "@/lib/platform-content/weekly-news"

export type PlatformPost = typeof blogPosts.$inferSelect

/** Identifiant de l'entreprise de la plateforme ; null si la variable est absente ou invalide (blog désactivé). */
export function platformBlogCompanyId(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.PLATFORM_BLOG_COMPANY_ID?.trim() ?? ""
  if (!/^\d{1,9}$/.test(raw)) return null
  const id = Number(raw)
  return id > 0 ? id : null
}

async function tolerant<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch {
    return fallback
  }
}

/** Un article programmé vidé de son texte (depuis l'éditeur) n'est jamais mis en ligne. */
const hasText = sql`btrim(${blogPosts.body}, E' \n\r\t') <> ''`

/** Publié, ou programmé dont l'heure est arrivée (visible avant même le passage du cron). */
const liveCondition = (now: Date) =>
  or(eq(blogPosts.status, "published"), and(eq(blogPosts.status, "scheduled"), lte(blogPosts.scheduledFor, now), hasText))

const publicationDate = sql`coalesce(${blogPosts.publishedAt}, ${blogPosts.scheduledFor})`

/** Date à afficher : publication réelle, sinon heure programmée. */
export const postDisplayDate = (p: Pick<PlatformPost, "publishedAt" | "scheduledFor">): Date | null => p.publishedAt ?? p.scheduledFor

/** Entreprise de la plateforme (slug pour servir ses images) ; null si non configurée, archivée ou suspendue. */
export async function getPlatformBlogIdentity(): Promise<{ id: number; slug: string; name: string } | null> {
  const id = platformBlogCompanyId()
  if (!id) return null
  return tolerant(null, async () => {
    const [row] = await db
      .select({ id: companies.id, slug: companies.slug, name: companies.name, status: companies.status })
      .from(companies)
      .where(eq(companies.id, id))
      .limit(1)
    if (!row || row.status === "ARCHIVED" || row.status === "SUSPENDED") return null
    return { id: row.id, slug: row.slug, name: row.name }
  })
}

export async function listPlatformLivePosts(now: Date = new Date()): Promise<PlatformPost[]> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return []
  return tolerant([], () =>
    db
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), liveCondition(now)))
      .orderBy(desc(publicationDate), desc(blogPosts.id)),
  )
}

export async function getPlatformLivePost(slug: string, now: Date = new Date()): Promise<PlatformPost | null> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return null
  return tolerant(null, async () => {
    const [row] = await db
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.slug, slug), liveCondition(now)))
      .limit(1)
    return row ?? null
  })
}

/** Dernier article en ligne publié dans les 7 derniers jours (bloc « SUR LE BLOG » du Ticket). */
export async function getRecentPlatformPost(now: Date): Promise<{ title: string; slug: string } | null> {
  const [last] = await listPlatformLivePosts(now)
  const when = last ? postDisplayDate(last) : null
  if (!last || !when || when.getTime() > now.getTime()) return null
  return now.getTime() - when.getTime() <= BLOG_RECENT_DAYS * 86_400_000 ? { title: last.title, slug: last.slug } : null
}

/** Image référencée par un article EN LIGNE de la plateforme (couverture ou corps). */
export async function isPlatformLiveImage(pathname: string, now: Date = new Date()): Promise<boolean> {
  const companyId = platformBlogCompanyId()
  if (!companyId || !isOwnBlogImage(pathname, companyId)) return false
  return tolerant(false, async () => {
    const [row] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(
        and(
          eq(blogPosts.companyId, companyId),
          liveCondition(now),
          sql`(${blogPosts.coverImage} = ${pathname} or position(${`(${pathname})`} in ${blogPosts.body}) > 0)`,
        ),
      )
      .limit(1)
    return Boolean(row)
  })
}

/** Super-admin et API : tous les articles de la plateforme (brouillons, programmés, publiés). */
export async function listPlatformPosts(): Promise<PlatformPost[]> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return []
  return db
    .select()
    .from(blogPosts)
    .where(eq(blogPosts.companyId, companyId))
    .orderBy(desc(sql`coalesce(${blogPosts.scheduledFor}, ${blogPosts.publishedAt}, ${blogPosts.createdAt})`), desc(blogPosts.id))
}

export type PlatformPostInput = {
  slug: string
  title: string
  summary: string
  body: string
  category: string
  coverImage: string | null
  coverAlt: string
  scheduledFor: Date
}

export type SavePostResult =
  | { kind: "created" | "updated"; id: number; slug: string }
  | { kind: "published"; slug: string }
  | { kind: "withdrawn"; slug: string }
  | { kind: "unavailable" }

/**
 * Crée ou met à jour un article programmé, SOUS L'ENTREPRISE DE LA PLATEFORME UNIQUEMENT (`companyId` vient de
 * l'environnement). Idempotent par slug. Un article déjà en ligne, ou déjà publié un jour, n'est jamais modifié.
 */
export async function savePlatformPost(input: PlatformPostInput, now: Date = new Date()): Promise<SavePostResult> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return { kind: "unavailable" }
  for (let attempt = 0; attempt < 2; attempt++) {
    const [existing] = await db
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.slug, input.slug)))
      .limit(1)
    if (existing) {
      if (isPostLive(existing, now) || existing.publishedAt) return { kind: "published", slug: input.slug }
      // Brouillon qui garde une heure programmée = dépublié par l'équipe : l'outil ne le remet pas en ligne.
      if (existing.status === "draft" && existing.scheduledFor) return { kind: "withdrawn", slug: input.slug }
      const rows = await db
        .update(blogPosts)
        .set({
          title: input.title,
          summary: input.summary,
          body: input.body,
          category: input.category,
          coverImage: input.coverImage,
          coverAlt: input.coverAlt,
          status: "scheduled",
          scheduledFor: input.scheduledFor,
          updatedAt: now,
        })
        .where(
          and(
            eq(blogPosts.companyId, companyId),
            eq(blogPosts.id, existing.id),
            ne(blogPosts.status, "published"),
            or(ne(blogPosts.status, "draft"), isNull(blogPosts.scheduledFor)),
          ),
        )
        .returning({ id: blogPosts.id })
      if (rows[0]) return { kind: "updated", id: rows[0].id, slug: input.slug }
      continue
    }
    const rows = await db
      .insert(blogPosts)
      .values({
        companyId,
        slug: input.slug,
        title: input.title,
        summary: input.summary,
        body: input.body,
        category: input.category,
        coverImage: input.coverImage,
        coverAlt: input.coverAlt,
        status: "scheduled",
        scheduledFor: input.scheduledFor,
      })
      .onConflictDoNothing()
      .returning({ id: blogPosts.id })
    if (rows[0]) return { kind: "created", id: rows[0].id, slug: input.slug }
  }
  return { kind: "published", slug: input.slug }
}

/** Cron horaire : les articles programmés dont l'heure est arrivée passent « published » (publishedAt = heure programmée). */
export async function publishDuePlatformPosts(now: Date): Promise<number> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return 0
  const rows = await db
    .update(blogPosts)
    .set({ status: "published", publishedAt: sql`${blogPosts.scheduledFor}`, updatedAt: now })
    .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.status, "scheduled"), lte(blogPosts.scheduledFor, now), hasText))
    .returning({ id: blogPosts.id })
  return rows.length
}

/** Super-admin « Dépublier » : article de la plateforme seulement (un id d'un autre tenant n'est jamais touché). */
export async function unpublishPlatformPost(id: number, now: Date = new Date()): Promise<boolean> {
  const companyId = platformBlogCompanyId()
  if (!companyId) return false
  const rows = await db
    .update(blogPosts)
    .set({ status: "draft", updatedAt: now })
    .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.id, id), ne(blogPosts.status, "draft")))
    .returning({ id: blogPosts.id })
  return rows.length > 0
}
