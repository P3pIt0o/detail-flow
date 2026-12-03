import { NextResponse } from "next/server"
import { requireCompanyMember } from "@/lib/admin"
import { isCompanyMember } from "@/lib/push/store"
import { getVisibleOffer, recordShopClick } from "@/lib/shop/store"
import { shopToday } from "@/lib/shop/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L111 — « Commander chez le partenaire » : compte le clic puis redirige vers
 * l'adresse ENREGISTRÉE au catalogue (jamais une adresse reçue du navigateur).
 * L'entreprise du clic vient UNIQUEMENT de la session (`requireCompanyMember`) ;
 * aucun paramètre de requête n'est lu. Offre inconnue, désactivée ou expirée :
 * 404 et aucun clic. Un super-admin en assistance (non membre) n'est pas compté.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCompanyMember()
  const { id: rawId } = await params
  const id = /^\d{1,9}$/.test(rawId) ? Number(rawId) : 0
  const offer = await getVisibleOffer(id, shopToday())
  if (!offer) return new NextResponse("Not found", { status: 404 })

  const counts = !ctx.isSuperAdmin || (await isCompanyMember(ctx.tenant.id, ctx.user.id))
  if (counts) {
    try {
      await recordShopClick({ productId: offer.id, partnerId: offer.partnerId, companyId: ctx.tenant.id })
    } catch (e) {
      // Le detailer arrive quand même chez le partenaire ; le clic perdu est journalisé.
      console.error("[boutique] clic non enregistré", e)
    }
  }

  const res = NextResponse.redirect(offer.url, 303)
  res.headers.set("Referrer-Policy", "no-referrer")
  res.headers.set("Cache-Control", "no-store")
  return res
}
