import Link from "next/link"
import Image from "next/image"
import { withTenant } from "@/lib/tenant-link"
import { blogImageSrc, resolveSummary } from "@/lib/blog/model"

export type BlogListPost = {
  id: number
  slug: string
  title: string
  summary: string
  body: string
  coverImage: string | null
  coverAlt: string
  publishedAt: Date | null
}

export const formatBlogDate = (d: Date | null) =>
  d ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : ""

/** Liste publique des articles (un seul H1 : « Blog »). Images : next/image avec tailles, `unoptimized` (D7). */
export function BlogList({
  posts,
  companySlug,
  linkTenant,
  spirit,
}: {
  posts: BlogListPost[]
  companySlug: string
  linkTenant: string | null
  spirit: boolean
}) {
  const title = spirit ? "spirit-title spirit-h1" : "text-3xl font-bold"
  const link = spirit ? "hover:text-[color:var(--spirit-pink)]" : "hover:underline"
  return (
    <>
      <header className="mb-10">
        {spirit && <span className="spirit-rule" />}
        <h1 className={`${title} mt-2`}>Blog</h1>
      </header>
      <ul className="grid gap-10 md:grid-cols-2 lg:grid-cols-3">
        {posts.map((p) => (
          <li key={p.id}>
            <article className="space-y-3">
              {p.coverImage && (
                <Image
                  src={blogImageSrc(companySlug, p.coverImage)}
                  alt={p.coverAlt}
                  width={800}
                  height={450}
                  sizes="(min-width: 1024px) 360px, (min-width: 768px) 50vw, 100vw"
                  unoptimized
                  loading="lazy"
                  className="aspect-video w-full rounded-lg object-cover"
                />
              )}
              <p className="text-xs opacity-60">{formatBlogDate(p.publishedAt)}</p>
              <h2 className="text-xl font-semibold">
                <Link href={withTenant(`/blog/${p.slug}`, linkTenant)} className={link}>
                  {p.title}
                </Link>
              </h2>
              <p className="opacity-80">{resolveSummary(p.summary, p.body)}</p>
            </article>
          </li>
        ))}
      </ul>
    </>
  )
}
