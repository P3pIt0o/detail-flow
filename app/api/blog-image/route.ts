import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { getCompanyMemberContext } from "@/lib/admin"
import { isOwnBlogImage } from "@/lib/blog/model"
import { blogEnabledFor, isPublishedBlogImage } from "@/lib/blog/server"
import { isPlatformLiveImage, platformBlogCompanyId } from "@/lib/blog/platform"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L78 (reprise L56) — Sert une image du blog. ISOLATION : le pathname doit porter le préfixe du tenant
 * désigné par `company` ET être référencé par un de ses articles PUBLIÉS ; sinon (brouillon) seul un
 * membre de CE tenant la voit. Une image d'un autre tenant → 404.
 */
export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("company")?.trim()
  const pathname = request.nextUrl.searchParams.get("p")?.trim()
  if (!slug || !pathname) return NextResponse.json({ error: "Paramètre manquant." }, { status: 400 })

  const [company] = await db
    .select({ id: companies.id, status: companies.status, customSiteKey: companies.customSiteKey })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1)
  if (!company || company.status === "ARCHIVED" || company.status === "SUSPENDED" || !isOwnBlogImage(pathname, company.id)) {
    return new NextResponse("Not found", { status: 404 })
  }

  // L187 : l'entreprise de la plateforme publie aussi des articles programmés (visibles dès l'heure, avant le cron).
  const isPlatform = platformBlogCompanyId() === company.id
  const published =
    (await blogEnabledFor(company)) &&
    ((await isPublishedBlogImage(company.id, pathname)) || (isPlatform && (await isPlatformLiveImage(pathname))))
  if (!published) {
    const ctx = await getCompanyMemberContext()
    if (!ctx || ctx.tenant.id !== company.id) return new NextResponse("Not found", { status: 404 })
  }

  const result = await get(pathname, { access: "private", ifNoneMatch: request.headers.get("if-none-match") ?? undefined })
  if (!result) return new NextResponse("Not found", { status: 404 })

  const cacheControl = published ? "public, max-age=300, must-revalidate" : "private, no-store"
  if (result.statusCode === 304) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: result.blob.etag, "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" },
    })
  }
  return new NextResponse(result.stream, {
    headers: {
      "Content-Type": result.blob.contentType,
      ETag: result.blob.etag,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  })
}
