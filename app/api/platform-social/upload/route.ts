import { NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { requireSuperAdmin } from "@/lib/admin"
import { isPlatformMediaPath, isVideoPath } from "@/lib/flow/social/media-path"
import { rejectUnauthorizedApi } from "@/lib/platform-social/api-auth"
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@/lib/platform-social/model"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L182 — jeton d'envoi direct (→ Blob PRIVÉ) d'un média de la plateforme. Super-admin ou secret d'API ;
 * chemin imposé `flow-social/platform-…`, jamais celui d'une entreprise.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (request.headers.has("authorization")) {
    const denied = rejectUnauthorizedApi(request)
    if (denied) return denied
  } else {
    await requireSuperAdmin()
  }
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  }
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!isPlatformMediaPath(pathname)) throw new Error("Chemin de téléversement non autorisé.")
        const video = isVideoPath(pathname)
        return {
          addRandomSuffix: true,
          allowedContentTypes: [video ? (/\.mov$/i.test(pathname) ? "video/quicktime" : "video/mp4") : "image/jpeg"],
          maximumSizeInBytes: video ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES,
        }
      },
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch {
    return NextResponse.json({ error: "Envoi refusé." }, { status: 400 })
  }
}
