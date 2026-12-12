import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { ALL_ROLES } from "@/lib/team/permissions"
import { blogEnabledFor, listOwnServicesForBlog } from "@/lib/blog/server"
import { BlogEditor } from "@/components/admin/blog/blog-editor"
import { canManageBlog } from "@/lib/blog/model"

export const metadata: Metadata = { title: "Nouvel article · DetailFlow" }

export default async function NewBlogPostPage() {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember(ALL_ROLES)
  if (!(await blogEnabledFor(tenant))) notFound()
  const services = await listOwnServicesForBlog(tenant.id)
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-bold">Nouvel article</h1>
      <BlogEditor companyId={tenant.id} companySlug={tenant.slug} canManage={canManageBlog(role, isSuperAdmin)} services={services} post={null} />
    </div>
  )
}
