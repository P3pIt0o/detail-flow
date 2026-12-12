import { type NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { ALL_ROLES } from "@/lib/team/permissions"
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
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  }
  // Rappel « envoi terminé » de Vercel : sans session, signature vérifiée par handleUpload,
  // et sans effet (rien n'est fait à la fin de l'envoi). Toute demande de jeton exige un membre.
  const companyId = body.type === "blob.generate-client-token" ? (await requireCompanyMember(ALL_ROLES)).tenant.id : null
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (companyId === null) throw new Error("Non autorisé.")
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
