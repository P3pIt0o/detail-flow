import { type NextRequest, NextResponse } from "next/server"
import { get } from "@vercel/blob"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { parseVisitPhotoPath } from "@/lib/visits/rules"
import { hasVisitPhoto } from "@/lib/visits/store"
import { canSeeBooking } from "@/lib/team/staff"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L105 — lecture d'une photo de fin de visite (Blob PRIVÉ), réservée aux membres de
 * l'entreprise propriétaire : chemin de SON dossier ET enregistré sur une de SES visites.
 * Sinon 404 (aucune indication sur l'existence du fichier).
 */
export async function GET(request: NextRequest) {
  const notFound = () => new NextResponse("Not found", { status: 404 })
  const ctx = await requireCompanyMember(ALL_ROLES)
  const p = request.nextUrl.searchParams.get("p")
  const parsed = p ? parseVisitPhotoPath(ctx.tenant.id, p) : null
  // L94 : le Collaborateur ne lit que les photos de SES rendez-vous.
  if (!p || !parsed || !(await canSeeBooking(ctx.tenant.id, ctx, parsed.bookingId)) || !(await hasVisitPhoto(ctx.tenant.id, p))) return notFound()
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
