import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { verifyMediaRequest } from "@/lib/flow/social/signing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// L182 : une vidéo de 100 Mo met plus de temps à être lue qu'une photo.
export const maxDuration = 60

/**
 * L127 — photo d'une publication lue par le réseau social via une adresse SIGNÉE et TEMPORAIRE
 * (HMAC du chemin + expiration, émise par le serveur). Les fichiers restent privés : sans
 * signature valide → 404, et seuls `flow-social/company-<id>-` et `flow-social/platform-` (L182) sont servis.
 */
export async function GET(request: NextRequest) {
  if (!isSocialPublishingConfigured()) return new NextResponse("Not found", { status: 404 })
  const sp = request.nextUrl.searchParams
  const p = sp.get("p")
  if (!verifyMediaRequest({ p, e: sp.get("e"), s: sp.get("s") }, new Date()) || !p) {
    return new NextResponse("Not found", { status: 404 })
  }
  try {
    const result = await get(p, { access: "private" })
    if (!result || result.statusCode !== 200) return new NextResponse("Not found", { status: 404 })
    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": /\.mp4$/i.test(p) ? "video/mp4" : /\.mov$/i.test(p) ? "video/quicktime" : "image/jpeg",
        ...(result.blob?.size ? { "Content-Length": String(result.blob.size) } : {}),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new NextResponse("Not found", { status: 404 })
  }
}
