import type { Metadata } from "next"
import Link from "next/link"
import Image from "next/image"
import { notFound } from "next/navigation"
import { siteConfig } from "@/config/site"
import { buildTenantMetadata, tenantCanonical } from "@/lib/seo/tenant-seo.server"
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo/structured-data"
import { withTenant } from "@/lib/tenant-link"
import { blogLinkTenant, getPublicBlogTenant, getPublishedPost } from "@/lib/blog/server"
import { blogCtaTarget, blogImageSrc, isOwnBlogImage, parseCities, resolveSummary } from "@/lib/blog/model"
import { BlogBody } from "@/lib/blog/render"
import { BlogFrame } from "@/components/blog/blog-frame"
import { formatBlogDate } from "@/components/blog/blog-list"

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const tenant = await getPublicBlogTenant()
  if (!tenant) return {}
  const post = await getPublishedPost(tenant.id, (await params).slug)
  if (!post) return {}
  const metadata = await buildTenantMetadata({
    path: `/blog/${post.slug}`,
    title: `${post.title} | ${tenant.name}`,
    description: resolveSummary(post.summary, post.body),
  })
  // Image de partage propre à l'article (couverture), sinon celle du site.
  if (!post.coverImage) return metadata
  const origin = new URL(await tenantCanonical("/")).origin
  const image = { url: `${origin}${blogImageSrc(tenant.slug, post.coverImage)}`, alt: post.coverAlt || post.title }
  return {
    ...metadata,
    openGraph: { ...metadata.openGraph, type: "article", images: [image] },
    twitter: { ...metadata.twitter, images: [image.url] },
  }
}

export default async function BlogPostPage({ params }: Params) {
  // Le slug est cherché DANS le tenant de l'hôte : l'article d'un autre tenant → 404.
  const tenant = await getPublicBlogTenant()
  if (!tenant) notFound()
  const post = await getPublishedPost(tenant.id, (await params).slug)
  if (!post) notFound()
  const linkTenant = await blogLinkTenant(tenant)
  const spirit = tenant.customSiteKey?.trim() === "spirit-acs"
  const cta = blogCtaTarget(siteConfig.cta.href, post.serviceId)
  const cities = parseCities(post.cities)
  const [url, homeUrl, blogUrl] = await Promise.all([tenantCanonical(`/blog/${post.slug}`), tenantCanonical("/"), tenantCanonical("/blog")])
  const origin = new URL(url).origin
  const coverSrc = post.coverImage ? blogImageSrc(tenant.slug, post.coverImage) : null
  const jsonLd = [
    buildBlogPostingJsonLd({
      title: post.title,
      description: resolveSummary(post.summary, post.body),
      url,
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt,
      author: { name: tenant.name, url: homeUrl },
      image: coverSrc ? `${origin}${coverSrc}` : null,
      cities,
    }),
    buildBreadcrumbJsonLd([
      { name: "Accueil", url: homeUrl },
      { name: "Blog", url: blogUrl },
      { name: post.title, url },
    ]),
  ]
  return (
    <BlogFrame spirit={spirit}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <nav aria-label="Fil d'Ariane" className="mb-4 text-sm opacity-70">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link href={withTenant("/", linkTenant)} className="hover:underline">
              Accueil
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li>
            <Link href={withTenant("/blog", linkTenant)} className="hover:underline">
              Blog
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page" className="line-clamp-1">
            {post.title}
          </li>
        </ol>
      </nav>
      <article>
        <header className="mb-8">
          {spirit && <span className="spirit-rule" />}
          <h1 className={`${spirit ? "spirit-title spirit-h1" : "text-3xl font-bold"} mt-2 text-balance`}>{post.title}</h1>
          <p className="mt-2 text-sm opacity-60">
            {formatBlogDate(post.publishedAt)}
            {cities.length ? ` · ${cities.join(", ")}` : ""}
          </p>
        </header>
        {coverSrc && (
          <Image
            src={coverSrc}
            alt={post.coverAlt}
            width={1200}
            height={675}
            sizes="(min-width: 768px) 720px, 100vw"
            unoptimized
            priority
            className="mb-8 aspect-video w-full rounded-lg object-cover"
          />
        )}
        <BlogBody
          body={post.body}
          imageUrl={(p) => (isOwnBlogImage(p, tenant.id) ? blogImageSrc(tenant.slug, p) : null)}
        />
      </article>
      <aside className="mt-12 rounded-lg border border-current/15 p-6 text-center">
        <p className="font-semibold">Prêt à prendre soin de votre véhicule ?</p>
        <Link
          href={withTenant(cta.href, linkTenant)}
          className={`mt-4 inline-flex min-h-11 items-center rounded-lg px-5 text-sm font-semibold ${
            spirit ? "bg-[color:var(--spirit-pink)] text-white" : "bg-primary text-primary-foreground"
          }`}
        >
          {cta.label}
        </Link>
      </aside>
      <p className="mt-8">
        <Link href={withTenant("/blog", linkTenant)} className="text-sm underline underline-offset-2">
          ← Tous les articles
        </Link>
      </p>
    </BlogFrame>
  )
}
