import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { blogEnabledFor, getOwnPost, listOwnScheduledDates, listOwnServicesForBlog } from "@/lib/blog/server"
import { BlogEditor } from "@/components/admin/blog/blog-editor"
import { canManageBlog } from "@/lib/blog/model"

export const metadata: Metadata = { title: "Modifier l'article · DetailFlow" }

export default async function EditBlogPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember()
  if (!(await blogEnabledFor(tenant))) notFound()
  const raw = (await params).id
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN
  // Un id d'un autre tenant (ou invalide) → 404, jamais le contenu.
  const post = Number.isInteger(id) ? await getOwnPost(tenant.id, id) : null
  if (!post) notFound()
  const services = await listOwnServicesForBlog(tenant.id)
  const scheduledFor = post.status === "scheduled" ? ((await listOwnScheduledDates(tenant.id)).get(post.id) ?? null) : null
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-bold">Modifier l&apos;article</h1>
      <BlogEditor companyId={tenant.id} companySlug={tenant.slug} canManage={canManageBlog(role, isSuperAdmin)} services={services} post={post} scheduledFor={scheduledFor} />
    </div>
  )
}
