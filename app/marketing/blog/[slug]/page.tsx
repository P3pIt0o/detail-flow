import type { Metadata } from "next"
import Link from "next/link"
import Image from "next/image"
import { notFound } from "next/navigation"
import { siteConfig } from "@/config/site"
import { Container } from "@/components/marketing/v4/primitives"
import { getPlatformBlogIdentity, getPlatformLivePost, postDisplayDate } from "@/lib/blog/platform"
import { blogImageSrc, isOwnBlogImage, PLATFORM_BLOG_CTA, resolveSummary } from "@/lib/blog/model"
import { BlogBody } from "@/lib/blog/render"
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo/structured-data"
import { formatBlogDate } from "@/components/blog/blog-list"

/** L187 — Article du blog de DetailFlow : le slug est cherché sous l'entreprise de la plateforme seulement. */
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

const baseUrl = () => siteConfig.seo.url.replace(/\/+$/, "")

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const post = await getPlatformLivePost((await params).slug)
  const identity = post ? await getPlatformBlogIdentity() : null
  if (!post || !identity) return {}
  const description = resolveSummary(post.summary, post.body)
  const image = post.coverImage ? { url: `${baseUrl()}${blogImageSrc(identity.slug, post.coverImage)}`, alt: post.coverAlt || post.title } : null
  return {
    title: post.title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: { type: "article", title: post.title, description, url: `/blog/${post.slug}`, ...(image ? { images: [image] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: post.title, description, ...(image ? { images: [image.url] } : {}) },
  }
}

export default async function PlatformBlogPostPage({ params }: Params) {
  const [post, identity] = await Promise.all([getPlatformLivePost((await params).slug), getPlatformBlogIdentity()])
  if (!post || !identity) notFound()
  const base = baseUrl()
  const url = `${base}/blog/${post.slug}`
  const coverSrc = post.coverImage ? blogImageSrc(identity.slug, post.coverImage) : null
  const date = postDisplayDate(post)
  const jsonLd = [
    buildBlogPostingJsonLd({
      title: post.title,
      description: resolveSummary(post.summary, post.body),
      url,
      publishedAt: date,
      updatedAt: post.updatedAt,
      author: { name: siteConfig.brand.name, url: base },
      image: coverSrc ? `${base}${coverSrc}` : null,
    }),
    buildBreadcrumbJsonLd([
      { name: "Accueil", url: base },
      { name: "Blog", url: `${base}/blog` },
      { name: post.title, url },
    ]),
  ]
  return (
    <div className="df-mkt min-h-screen bg-background font-sans text-foreground antialiased">
      <Container className="max-w-3xl py-12 sm:py-16">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
        <nav aria-label="Fil d'Ariane" className="mb-4 text-sm text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1">
            <li>
              <Link href="/" className="hover:underline">
                Accueil
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li>
              <Link href="/blog" className="hover:underline">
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
            {post.category && <p className="mb-2 font-mono text-xs font-semibold uppercase text-primary">{post.category}</p>}
            <h1 className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">{post.title}</h1>
            <p className="mt-2 font-mono text-xs text-muted-foreground">{formatBlogDate(date)}</p>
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
              className="mb-8 aspect-video w-full rounded-xl border border-border object-cover"
            />
          )}
          <BlogBody body={post.body} imageUrl={(p) => (isOwnBlogImage(p, identity.id) ? blogImageSrc(identity.slug, p) : null)} />
        </article>
        <aside className="mt-12 rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-semibold text-foreground">Prêt à gagner du temps sur votre activité ?</p>
          <Link
            href={PLATFORM_BLOG_CTA.href}
            className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
          >
            {PLATFORM_BLOG_CTA.label}
          </Link>
        </aside>
        <p className="mt-8">
          <Link href="/blog" className="text-sm underline underline-offset-2">
            ← Tous les articles
          </Link>
        </p>
      </Container>
    </div>
  )
}
