import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { verifyMediaRequest } from "@/lib/flow/social/signing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L127 — photo d'une publication lue par le réseau social via une adresse SIGNÉE et TEMPORAIRE
 * (HMAC du chemin + expiration, émise par le serveur). Les fichiers restent privés : sans
 * signature valide → 404, et seul le préfixe `flow-social/company-<id>-` est servi.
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
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new NextResponse("Not found", { status: 404 })
  }
}
