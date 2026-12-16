import { readTicketChoice } from "@/lib/formation/store"
import { subscribeFromFormation } from "./data"

/**
 * L175 — seconde confirmation du Ticket. Ouvrir le lien de l'e-mail (GET) n'écrit RIEN : un antivirus de messagerie
 * ouvre les liens avant la personne. L'inscription n'a lieu qu'au bouton (POST). Aucune session requise : l'adresse
 * vient du jeton signé par le serveur et envoyé à cette seule adresse.
 */
const back = (etat: string): Response => new Response(null, { status: 303, headers: { Location: `/formation?ticket=${etat}` } })

// Page autonome, sans script ni mesure d'audience : le jeton reste hors de tout outil tiers.
// `token` a passé la vérification de signature : deux parties base64url, sans caractère à échapper.
const page = (token: string) => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Confirmer mon inscription au Ticket</title></head>
<body style="margin:0;background:#0b1220;color:#f6f8fc;font-family:system-ui,sans-serif">
<main style="max-width:420px;margin:0 auto;padding:48px 20px">
<h1 style="font-size:28px;line-height:1.2">Le Ticket DetailFlow</h1>
<p style="font-size:17px;line-height:1.5">Une dernière étape : confirme pour le recevoir chaque semaine. Désinscription en un clic.</p>
<form method="post" action="/formation/ticket">
<input type="hidden" name="t" value="${token}">
<button type="submit" style="width:100%;min-height:52px;border:0;border-radius:12px;background:#1f6bff;color:#fff;font-size:17px;font-weight:700">Confirmer mon inscription au Ticket</button>
</form>
<p style="margin-top:20px"><a href="/formation" style="color:#f6f8fc;font-size:16px">Ne pas m'inscrire</a></p>
</main></body></html>`

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("t")
  if (!token || !readTicketChoice(token)) return back("expire")
  return new Response(page(token), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  })
}

export async function POST(request: Request): Promise<Response> {
  const form = await request.formData().catch(() => null)
  const choix = readTicketChoice(form?.get("t"))
  if (!choix) return back("expire")
  try {
    return back(
      await subscribeFromFormation({
        email: choix.email,
        firstName: choix.firstName,
        company: null,
        country: choix.country,
        consent: true,
        source: "inscription formation detailflow.fr/formation",
      }),
    )
  } catch (e) {
    console.error("[formation] Inscription au Ticket non faite :", e instanceof Error ? e.message : e)
    return back("erreur")
  }
}
