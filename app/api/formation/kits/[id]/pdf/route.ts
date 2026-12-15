/**
 * L178 — `GET /api/formation/kits/[id]/pdf`. `?v=vierge` : public, sans aucune donnée. Sinon : « à mon nom »,
 * identité lue UNIQUEMENT dans la session (aucun identifiant d'utilisateur ou d'entreprise dans l'URL).
 */
import { getKit } from "@/lib/formation/kits/content"
import { renderKitPdf } from "@/lib/formation/kits/pdf"
import { loadKitProfile } from "@/lib/formation/kits/profile"
import { getFormationUser } from "@/lib/formation/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Versions vierges : identiques pour tout le monde, une entrée par kit au plus. */
const blank = new Map<string, Buffer>()

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const kit = getKit((await params).id)
  if (!kit) return new Response("Document introuvable.", { status: 404 })

  const isBlank = new URL(req.url).searchParams.get("v") === "vierge"
  let pdf = isBlank ? blank.get(kit.id) : undefined
  if (!pdf) {
    let profile = null
    if (!isBlank) {
      const user = await getFormationUser()
      if (!user) return new Response("Connectez-vous pour télécharger ce document à votre nom.", { status: 401 })
      profile = await loadKitProfile(user)
    }
    pdf = await renderKitPdf(kit, profile)
    if (isBlank) blank.set(kit.id, pdf)
  }

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${kit.id}${isBlank ? "-vierge" : ""}.pdf"`,
      "Cache-Control": isBlank ? "public, max-age=3600" : "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  })
}
