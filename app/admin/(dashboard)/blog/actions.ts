"use server"

import { revalidatePath } from "next/cache"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { blogPosts } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { blogEnabledFor, serviceBelongsToCompany } from "@/lib/blog/server"
import {
  BLOG_EDIT_PUBLISHED_DENIED,
  BLOG_EDIT_SCHEDULED_DENIED,
  BLOG_SCHEDULED_BODY_REQUIRED,
  BLOG_SCHEDULED_SLUG_LOCKED,
  BLOG_MANAGE_DENIED,
  BLOG_SERVICE_INVALID,
  BLOG_SLUG_LOCKED,
  BLOG_SLUG_TAKEN,
  canManageBlog,
  isSlugLocked,
  slugifyTitle,
  uniqueSlug,
  validateBlogInput,
  type BlogInput,
  type RawBlogInput,
} from "@/lib/blog/model"

const BLOG_BODY_REQUIRED = "Rédigez l'article avant de le publier."

export type BlogActionResult = { ok: true; id: number } | { ok: false; error: string }

/**
 * Tenant = session (`requireCompanyMember`) ; site compatible vérifié côté serveur.
 * Jamais de companyId du client. `canManage` : OWNER / ADMIN (ou super-admin) — seuls autorisés
 * à publier, dépublier, supprimer ou modifier un article publié.
 */
async function guard(): Promise<{ companyId: number; canManage: boolean } | { error: string }> {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember()
  if (!(await blogEnabledFor(tenant))) return { error: "Le blog n'est pas disponible sur votre site." }
  return { companyId: tenant.id, canManage: canManageBlog(role, isSuperAdmin) }
}

const wantedSlug = (raw: RawBlogInput, title: string) =>
  slugifyTitle(typeof raw.slug === "string" && raw.slug.trim() ? raw.slug : title)

/** Premier slug libre dans CE tenant (hors l'article `exceptId` en cas de modification). */
async function freeSlug(companyId: number, base: string, exceptId?: number): Promise<string> {
  const rows = await db.select({ id: blogPosts.id, slug: blogPosts.slug }).from(blogPosts).where(eq(blogPosts.companyId, companyId))
  return uniqueSlug(base, new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.slug)))
}

/** Violation de l'index unique (companyId, slug) : deux enregistrements simultanés sur la même adresse. */
const isUniqueViolation = (e: unknown) =>
  typeof e === "object" && e !== null && ((e as { code?: string }).code === "23505" || /unique|duplicate/i.test(String((e as Error).message)))

/** Prestation liée : doit appartenir au tenant de la session (un id d'un autre tenant est refusé). */
async function checkService(companyId: number, value: BlogInput): Promise<string | null> {
  if (value.serviceId === null) return null
  return (await serviceBelongsToCompany(companyId, value.serviceId)) ? null : BLOG_SERVICE_INVALID
}

function refresh() {
  revalidatePath("/admin/blog")
  revalidatePath("/blog", "layout")
}

export async function createBlogPost(raw: RawBlogInput): Promise<BlogActionResult> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  const v = validateBlogInput(raw, g.companyId)
  if (!v.ok) return { ok: false, error: v.error }
  const serviceError = await checkService(g.companyId, v.value)
  if (serviceError) return { ok: false, error: serviceError }
  const slug = await freeSlug(g.companyId, wantedSlug(raw, v.value.title))
  try {
    const [row] = await db
      .insert(blogPosts)
      .values({ companyId: g.companyId, slug, ...v.value })
      .returning({ id: blogPosts.id })
    refresh()
    return { ok: true, id: row.id }
  } catch (e) {
    return { ok: false, error: isUniqueViolation(e) ? BLOG_SLUG_TAKEN : "Création impossible, réessayez." }
  }
}

export async function updateBlogPost(id: number, raw: RawBlogInput): Promise<BlogActionResult> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  if (!Number.isSafeInteger(id)) return { ok: false, error: "Article introuvable." }
  const v = validateBlogInput(raw, g.companyId)
  if (!v.ok) return { ok: false, error: v.error }
  const [current] = await db
    .select({ slug: blogPosts.slug, status: blogPosts.status, publishedAt: blogPosts.publishedAt })
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), eq(blogPosts.companyId, g.companyId)))
    .limit(1)
  if (!current) return { ok: false, error: "Article introuvable." }
  // EMPLOYEE : brouillons uniquement.
  if (current.status === "published" && !g.canManage) return { ok: false, error: BLOG_EDIT_PUBLISHED_DENIED }
  // Un article en ligne garde les mêmes exigences qu'à la publication (corps non vide).
  if (current.status === "published" && !v.value.body.trim()) return { ok: false, error: BLOG_BODY_REQUIRED }
  // L187 : un article programmé partira en ligne tout seul — mêmes droits et exigences qu'un article publié.
  const scheduled = current.status === "scheduled"
  if (scheduled && !g.canManage) return { ok: false, error: BLOG_EDIT_SCHEDULED_DENIED }
  if (scheduled && !v.value.body.trim()) return { ok: false, error: BLOG_SCHEDULED_BODY_REQUIRED }
  const serviceError = await checkService(g.companyId, v.value)
  if (serviceError) return { ok: false, error: serviceError }
  const hasSlug = typeof raw.slug === "string" && raw.slug.trim() !== ""
  let slug: string | undefined
  if (hasSlug) {
    const wanted = wantedSlug(raw, v.value.title)
    if (isSlugLocked(current.publishedAt)) {
      // Adresse figée dès la première publication : seul un renvoi à l'identique est accepté.
      if (wanted !== current.slug) return { ok: false, error: BLOG_SLUG_LOCKED }
    } else if (wanted !== current.slug) {
      if (scheduled) return { ok: false, error: BLOG_SCHEDULED_SLUG_LOCKED }
      slug = await freeSlug(g.companyId, wanted, id)
    }
  }
  try {
    const rows = await db
      .update(blogPosts)
      .set({ ...v.value, ...(slug ? { slug } : {}), updatedAt: new Date() })
      // EMPLOYEE : la condition de statut empêche d'écraser un article publié entre-temps.
      .where(
        and(
          eq(blogPosts.id, id),
          eq(blogPosts.companyId, g.companyId),
          g.canManage ? undefined : eq(blogPosts.status, "draft"),
        ),
      )
      .returning({ id: blogPosts.id })
    if (!rows.length) return { ok: false, error: "Article introuvable." }
  } catch (e) {
    return { ok: false, error: isUniqueViolation(e) ? BLOG_SLUG_TAKEN : "Enregistrement impossible, réessayez." }
  }
  refresh()
  return { ok: true, id }
}

async function setStatus(id: number, status: "draft" | "published"): Promise<BlogActionResult> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  if (!g.canManage) return { ok: false, error: BLOG_MANAGE_DENIED }
  if (!Number.isSafeInteger(id)) return { ok: false, error: "Article introuvable." }
  const [post] = await db
    .select({ body: blogPosts.body, publishedAt: blogPosts.publishedAt, coverImage: blogPosts.coverImage, coverAlt: blogPosts.coverAlt })
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), eq(blogPosts.companyId, g.companyId)))
    .limit(1)
  if (!post) return { ok: false, error: "Article introuvable." }
  if (status === "published" && !post.body.trim()) return { ok: false, error: BLOG_BODY_REQUIRED }
  if (status === "published" && post.coverImage && !post.coverAlt.trim()) {
    return { ok: false, error: "Décrivez la photo de couverture avant de publier." }
  }
  await db
    .update(blogPosts)
    .set({
      status,
      publishedAt: status === "published" ? (post.publishedAt ?? new Date()) : post.publishedAt,
      updatedAt: new Date(),
    })
    .where(and(eq(blogPosts.id, id), eq(blogPosts.companyId, g.companyId)))
  refresh()
  return { ok: true, id }
}

export async function publishBlogPost(id: number): Promise<BlogActionResult> {
  return setStatus(id, "published")
}

export async function unpublishBlogPost(id: number): Promise<BlogActionResult> {
  return setStatus(id, "draft")
}

export async function deleteBlogPost(id: number): Promise<BlogActionResult> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  if (!g.canManage) return { ok: false, error: BLOG_MANAGE_DENIED }
  if (!Number.isSafeInteger(id)) return { ok: false, error: "Article introuvable." }
  const rows = await db
    .delete(blogPosts)
    .where(and(eq(blogPosts.id, id), eq(blogPosts.companyId, g.companyId)))
    .returning({ id: blogPosts.id })
  if (!rows.length) return { ok: false, error: "Article introuvable." }
  refresh()
  return { ok: true, id }
}
