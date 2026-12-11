import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { requireCompanyMember, requireSuperAdmin } from "@/lib/admin"
import { isCatalogImage, isVisibleShopImage } from "@/lib/shop/store"
import { SHOP_IMAGE_MAX_BYTES, SHOP_IMAGE_TYPES, isShopImagePath, shopToday } from "@/lib/shop/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L111 — photos des offres partenaires (Blob PRIVÉ).
 *
 * POST : jeton d'envoi direct navigateur → Blob, réservé au SUPER-ADMIN, chemin
 *        imposé `shop/products/…`, JPEG/PNG/WebP, 2 Mo maximum.
 * GET  : lecture réservée à un compte connecté :
 *        - `?admin=1` : super-admin seulement, toute photo du catalogue (aperçu) ;
 *        - sinon : membre d'une entreprise, photo d'une offre ACTUELLEMENT visible.
 *        Sinon 404 (aucune indication sur l'existence du fichier).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  }
  // Rappel « envoi terminé » de Vercel : sans session, signature vérifiée par handleUpload,
  // sans effet. Toute demande de jeton exige un super-admin.
  const allowed = body.type === "blob.generate-client-token" ? Boolean(await requireSuperAdmin()) : false
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!allowed) throw new Error("Non autorisé.")
        if (!isShopImagePath(pathname)) throw new Error("Chemin de photo non autorisé.")
        return {
          access: "private",
          addRandomSuffix: true,
          allowedContentTypes: [...SHOP_IMAGE_TYPES],
          maximumSizeInBytes: SHOP_IMAGE_MAX_BYTES,
        }
      },
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch {
    return NextResponse.json({ error: "Envoi refusé." }, { status: 400 })
  }
}

export async function GET(request: NextRequest) {
  const notFound = () => new NextResponse("Not found", { status: 404 })
  const p = request.nextUrl.searchParams.get("p")
  const adminView = request.nextUrl.searchParams.get("admin") === "1"
  if (!isShopImagePath(p)) return notFound()
  if (adminView) {
    await requireSuperAdmin()
    if (!(await isCatalogImage(p))) return notFound()
  } else {
    await requireCompanyMember()
    if (!(await isVisibleShopImage(p, shopToday()))) return notFound()
  }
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
