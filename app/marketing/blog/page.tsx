import type { Metadata } from "next"
import Link from "next/link"
import Image from "next/image"
import { notFound } from "next/navigation"
import { Container, Eyebrow } from "@/components/marketing/v4/primitives"
import { getPlatformBlogIdentity, listPlatformLivePosts, platformBlogCompanyId, postDisplayDate } from "@/lib/blog/platform"
import { blogImageSrc, parisLongDayLabel, resolveSummary } from "@/lib/blog/model"

/**
 * L187 — Blog de DetailFlow (detailflow.fr/blog). Lit directement les articles de `PLATFORM_BLOG_COMPANY_ID` :
 * jamais ceux d'un detailer (les blogs des sites des detailers sont servis ailleurs, par tenant).
 */
export const dynamic = "force-dynamic"

const DESCRIPTION = "Conseils et actualités du detailing automobile, par l'équipe DetailFlow."

export async function generateMetadata(): Promise<Metadata> {
  const posts = platformBlogCompanyId() ? await listPlatformLivePosts() : []
  return {
    title: "Blog",
    description: DESCRIPTION,
    alternates: { canonical: "/blog" },
    ...(posts.length ? {} : { robots: { index: false, follow: true } }),
  }
}

export default async function PlatformBlogPage() {
  if (!platformBlogCompanyId()) notFound()
  const [identity, posts] = await Promise.all([getPlatformBlogIdentity(), listPlatformLivePosts()])
  if (!identity) notFound()
  return (
    <div className="df-mkt min-h-screen bg-background font-sans text-foreground antialiased">
      <Container className="max-w-5xl py-12 sm:py-16">
        <Eyebrow>Blog</Eyebrow>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Blog DetailFlow</h1>
        <p className="mt-2 text-muted-foreground">{DESCRIPTION}</p>
        {posts.length === 0 ? (
          <p className="mt-10 text-muted-foreground">Les premiers articles arrivent bientôt.</p>
        ) : (
          <ul className="mt-10 grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {posts.map((p) => {
              const date = postDisplayDate(p)
              return (
              <li key={p.id}>
                <article className="space-y-3">
                  {p.coverImage && (
                    <Image
                      src={blogImageSrc(identity.slug, p.coverImage)}
                      alt={p.coverAlt}
                      width={800}
                      height={450}
                      sizes="(min-width: 1024px) 320px, (min-width: 768px) 50vw, 100vw"
                      unoptimized
                      loading="lazy"
                      className="aspect-video w-full rounded-xl border border-border object-cover"
                    />
                  )}
                  {p.category && <p className="font-mono text-xs font-semibold uppercase text-primary">{p.category}</p>}
                  <h2 className="text-lg font-semibold text-foreground">
                    <Link href={`/blog/${p.slug}`} className="hover:underline">
                      {p.title}
                    </Link>
                  </h2>
                  {date && <p className="font-mono text-xs text-muted-foreground">{parisLongDayLabel(date)}</p>}
                  <p className="text-[15px] leading-relaxed text-muted-foreground">{resolveSummary(p.summary, p.body)}</p>
                </article>
              </li>
              )
            })}
          </ul>
        )}
      </Container>
    </div>
  )
}
