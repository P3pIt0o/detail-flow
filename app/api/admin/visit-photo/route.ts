import { type NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings } from "@/lib/db/schema"
import { getCompanyMemberContext } from "@/lib/admin"
import { MAX_PHOTO_BYTES, parseVisitPhotoPath } from "@/lib/visits/rules"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L105 — jeton d'envoi direct (navigateur → Blob PRIVÉ) d'une photo de fin de visite.
 * Chemin imposé `visit-photos/company-<id>/booking-<id>/…` de l'entreprise du membre
 * (entreprise résolue côté serveur), réservation re-vérifiée comme lui appartenant.
 * Le chemin est ensuite enregistré par `recordVisitPhotoAction` (mêmes vérifications).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const ctx = await getCompanyMemberContext()
  if (!ctx) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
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
        const parsed = parseVisitPhotoPath(companyId, pathname)
        if (!parsed) throw new Error("Chemin de photo non autorisé.")
        const [owned] = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.id, parsed.bookingId), eq(bookings.companyId, companyId), eq(bookings.isDemoData, false)))
          .limit(1)
        if (!owned) throw new Error("Réservation introuvable.")
        return {
          access: "private",
          addRandomSuffix: true,
          allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: MAX_PHOTO_BYTES,
        }
      },
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch {
    return NextResponse.json({ error: "Envoi refusé." }, { status: 400 })
  }
}
