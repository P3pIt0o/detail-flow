import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { parseVisitPhotoPath } from "@/lib/visits/rules"
import { readShareToken } from "@/lib/visits/share"
import { sharedVisitPhotos } from "@/lib/visits/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L160 — photo vue par le CLIENT depuis son lien signé. Revérifie à CHAQUE lecture la
 * signature, l'expiration, l'envoi activé et l'appartenance de la photo à la visite.
 * Sinon 404 (aucune indication).
 */
export async function GET(request: NextRequest) {
  const notFound = () => new NextResponse("Not found", { status: 404 })
  const share = readShareToken(request.nextUrl.searchParams.get("t"), process.env.BETTER_AUTH_SECRET, new Date())
  const p = request.nextUrl.searchParams.get("p")
  if (!share || !p || parseVisitPhotoPath(share.companyId, p)?.bookingId !== share.bookingId) return notFound()
  if (!(await sharedVisitPhotos(share.companyId, share.bookingId)).some((x) => x.pathname === p)) return notFound()
  try {
    const result = await get(p, { access: "private" })
    if (!result || result.statusCode !== 200) return notFound()
    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": result.blob.contentType || "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
      },
    })
  } catch {
    return notFound()
  }
}
