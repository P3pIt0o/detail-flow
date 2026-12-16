import type { Metadata } from "next"
import Link from "next/link"
import { requireCompanyMember } from "@/lib/admin"
import { listOwnPosts, listOwnScheduledDates, siteSupportsBlog } from "@/lib/blog/server"
import { BlogRowActions } from "@/components/admin/blog/blog-row-actions"
import { BlogUnavailable } from "@/components/admin/blog/blog-locked"
import { canManageBlog, parisScheduledLabel } from "@/lib/blog/model"

export const metadata: Metadata = { title: "Blog · DetailFlow" }
export const dynamic = "force-dynamic"

export default async function AdminBlogPage() {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember()
  const canManage = canManageBlog(role, isSuperAdmin)
  if (!siteSupportsBlog(tenant.customSiteKey)) return <BlogUnavailable />
  const [posts, scheduledDates] = await Promise.all([listOwnPosts(tenant.id), listOwnScheduledDates(tenant.id)])
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Blog</h1>
        <Link href="/admin/blog/nouveau" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
          Nouvel article
        </Link>
      </div>
      {posts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Aucun article pour l&apos;instant. Le lien « Blog » apparaîtra sur votre site dès votre premier article publié.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/admin/blog/${p.id}`} className="font-medium hover:underline">
                  {p.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {p.status === "published" && p.publishedAt
                    ? `Publié le ${p.publishedAt.toLocaleDateString("fr-FR")}`
                    : scheduledDates.has(p.id)
                      ? `Programmé le ${parisScheduledLabel(scheduledDates.get(p.id)!)}`
                      : `Modifié le ${p.updatedAt.toLocaleDateString("fr-FR")}`}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    p.status === "published" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {p.status === "published" ? "Publié" : p.status === "scheduled" ? "Programmé" : "Brouillon"}
                </span>
                {canManage && <BlogRowActions id={p.id} published={p.status === "published"} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
