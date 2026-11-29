import { type NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { requireCompanyMember } from "@/lib/admin"
import { isSocialPublishingConfigured, MAX_UPLOAD_BYTES } from "@/lib/flow/social/config"
import { isCompanyMediaPath } from "@/lib/flow/social/media-path"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L127 — jeton d'envoi direct (navigateur → Blob PRIVÉ) des photos d'une publication.
 * OWNER/ADMIN seulement ; chemin imposé `flow-social/company-<id>-…` de l'entreprise du membre.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!isSocialPublishingConfigured()) {
    return NextResponse.json({ error: "La publication Instagram arrive bientôt." }, { status: 503 })
  }
  const companyId = ctx.tenant.id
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
        if (!isCompanyMediaPath(companyId, pathname)) throw new Error("Chemin de téléversement non autorisé.")
        return {
          addRandomSuffix: true,
          allowedContentTypes: ["image/jpeg"],
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
        }
      },
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch {
    return NextResponse.json({ error: "Envoi refusé." }, { status: 400 })
  }
}
