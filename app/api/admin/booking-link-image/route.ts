import { type NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"
import { getCompanyMemberContext } from "@/lib/admin"
import { bookingLinkImagePrefix } from "@/lib/booking-link/settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L108 — Jeton d'UPLOAD CLIENT pour la bannière et le logo du lien de
 * réservation (même modèle que /api/admin/hero-image) : Blob PRIVÉ, pathname
 * imposé sous le préfixe de l'entreprise connectée, types et poids revalidés
 * par le jeton. Ouvert aussi aux sites sur mesure (le lien leur est accessible).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await getCompanyMemberContext()
    if (!ctx) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
    }
    // Mêmes rôles que l'enregistrement (saveBookingLinkImage) : pas de Blob orphelin déposé par un employé.
    if (!(ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN")) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 403 })
    }
    const prefix = bookingLinkImagePrefix(ctx.tenant.id)
    const body = (await request.json()) as HandleUploadBody

    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(prefix) || pathname.includes("..")) {
          throw new Error("Chemin d'image non autorisé.")
        }
        return {
          access: "private",
          addRandomSuffix: true,
          allowedContentTypes: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
          maximumSizeInBytes: 6 * 1024 * 1024, // 6 Mo
        }
      },
      // Rien à faire : le pathname est renvoyé au client, qui l'enregistre via saveBookingLinkImage.
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Échec de l'envoi de l'image." },
      { status: 400 },
    )
  }
}
