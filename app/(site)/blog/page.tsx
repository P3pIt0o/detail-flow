import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { buildTenantMetadata } from "@/lib/seo/tenant-seo.server"
import { blogLinkTenant, getPublicBlogTenant, listPublishedPosts } from "@/lib/blog/server"
import { BlogFrame } from "@/components/blog/blog-frame"
import { BlogList } from "@/components/blog/blog-list"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await getPublicBlogTenant()
  if (!tenant) return {}
  return buildTenantMetadata({
    path: "/blog",
    title: `Blog | ${tenant.name}`,
    description: `Conseils et actualités de ${tenant.name} : entretien, detailing et soin de votre véhicule.`,
  })
}

export default async function BlogIndexPage() {
  // Tenant résolu côté serveur depuis l'hôte ; sans droit `blog`, site sans blog ou sans article publié → 404.
  const tenant = await getPublicBlogTenant()
  if (!tenant) notFound()
  const posts = await listPublishedPosts(tenant.id)
  if (posts.length === 0) notFound()
  const spirit = tenant.customSiteKey?.trim() === "spirit-acs"
  return (
    <BlogFrame spirit={spirit} wide>
      <BlogList posts={posts} companySlug={tenant.slug} linkTenant={await blogLinkTenant(tenant)} spirit={spirit} />
    </BlogFrame>
  )
}
