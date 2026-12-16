import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { isPartnerImage } from "@/lib/shop/partner"
import { requirePartner } from "@/lib/shop/partner-guard"
import { isShopImagePath } from "@/lib/shop/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** L172 — photo d'un article (Blob privé), réservée au partenaire qui le vend. Sinon 404. */
export async function GET(request: NextRequest) {
  const notFound = () => new NextResponse("Not found", { status: 404 })
  const p = request.nextUrl.searchParams.get("p")
  if (!isShopImagePath(p)) return notFound()
  const partner = await requirePartner()
  if (!partner || !(await isPartnerImage(partner.partnerId, p))) return notFound()
  try {
    const result = await get(p, { access: "private" })
    if (!result || result.statusCode !== 200) return notFound()
    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": result.blob.contentType || "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return notFound()
  }
}
