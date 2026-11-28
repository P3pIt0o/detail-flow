import { recordClickSigned } from "@/lib/campaigns/store"

export const dynamic = "force-dynamic"

/**
 * L90 — Bouton « Réserver » d'un e-mail de campagne. Vérifie le jeton (usage
 * « clic », tenant de la ligne), enregistre le premier clic, puis redirige vers
 * la page de réservation DU tenant, calculée côté serveur (aucune URL reçue :
 * pas de redirection ouverte). Lien faux : page neutre, rien d'enregistré.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const target = await recordClickSigned(url.searchParams.get("r"), url.searchParams.get("t"))
  if (!target) {
    return new Response("Lien invalide.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
    })
  }
  const location = target.startsWith("http") ? target : new URL(target, url.origin).toString()
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
}
