import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { readBookingLinkSettings } from "@/lib/booking-link/settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L108 — Sert PUBLIQUEMENT la bannière ou le logo du lien de réservation.
 *
 * ISOLATION : `?company=<slug>&kind=banner|logo`. On ne sert QUE l'image
 * enregistrée dans `siteContent.bookingLink` de CETTE entreprise, relue et
 * revalidée sous son propre préfixe (`readBookingLinkSettings(…, company.id)`).
 * Aucun pathname n'est accepté depuis la requête : impossible d'exfiltrer un
 * autre blob privé. 404 si entreprise introuvable, archivée, ou sans image.
 */
export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("company")?.trim()
  const kind = request.nextUrl.searchParams.get("kind")
  if (!slug || (kind !== "banner" && kind !== "logo")) {
    return NextResponse.json({ error: "Paramètre manquant." }, { status: 400 })
  }

  const [company] = await db
    .select({ id: companies.id, siteContent: companies.siteContent, status: companies.status })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1)

  if (!company || company.status === "ARCHIVED" || company.status === "SUSPENDED") {
    return new NextResponse("Not found", { status: 404 })
  }

  const settings = readBookingLinkSettings(company.siteContent, company.id)
  const stored = kind === "banner" ? settings.bannerUrl : settings.logoUrl
  if (!stored) {
    return new NextResponse("Not found", { status: 404 })
  }

  const result = await get(stored, {
    access: "private",
    ifNoneMatch: request.headers.get("if-none-match") ?? undefined,
  })

  if (!result) {
    return new NextResponse("Not found", { status: 404 })
  }

  if (result.statusCode === 304) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: result.blob.etag,
        "Cache-Control": "public, max-age=300, must-revalidate",
      },
    })
  }

  return new NextResponse(result.stream, {
    headers: {
      "Content-Type": result.blob.contentType,
      ETag: result.blob.etag,
      "Cache-Control": "public, max-age=300, must-revalidate",
    },
  })
}
