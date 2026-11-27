import { type NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { getCompanyMemberContext } from "@/lib/admin"
import { blogImagePrefix } from "@/lib/blog/model"
import { blogEnabledFor } from "@/lib/blog/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"]
const MAX_IMAGE_BYTES = 6 * 1024 * 1024

/**
 * L78 (reprise L56) — Jeton de téléversement Blob pour les images du blog : membre connecté + droit `blog`
 * + site compatible ; préfixe imposé = SON entreprise (jamais un companyId du client).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const ctx = await getCompanyMemberContext()
  if (!ctx) return NextResponse.json({ error: "Non autorisé." }, { status: 401 })
  if (!(await blogEnabledFor(ctx.tenant))) {
    return NextResponse.json({ error: "Fonctionnalité non incluse dans votre formule." }, { status: 403 })
  }
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  }
  const prefix = blogImagePrefix(ctx.tenant.id)
  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(prefix) || pathname.includes("..")) throw new Error("Chemin de téléversement non autorisé.")
        return { addRandomSuffix: true, allowedContentTypes: ALLOWED_TYPES, maximumSizeInBytes: MAX_IMAGE_BYTES }
      },
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(jsonResponse)
  } catch {
    return NextResponse.json({ error: "Échec du téléversement." }, { status: 400 })
  }
}
