import { verifyUnsubscribeToken } from "@/lib/newsletter/token"
import { escapeHtml } from "@/lib/newsletter/template"
import { unsubscribeAddress } from "@/lib/newsletter/store"

export const dynamic = "force-dynamic"

/**
 * L109 — Désinscription des nouveautés, sans connexion.
 * - GET (lien de l'e-mail) : page avec UN bouton ; n'écrit rien (les antivirus
 *   qui suivent les liens ne désinscrivent personne).
 * - POST : bouton de la page OU « un clic » des messageries
 *   (List-Unsubscribe-Post: List-Unsubscribe=One-Click) → désinscription immédiate.
 * Seul un jeton HMAC valide permet d'agir ; aucune information sur l'existence d'une adresse.
 */

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} — DetailFlow</title></head>
<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#fbfcfe;color:#141a26">
<main style="max-width:440px;margin:0 auto;padding:64px 20px;text-align:center"><h1 style="font-size:22px">${escapeHtml(title)}</h1>${body}</main></body></html>`
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  })
}

const invalid = () =>
  page("Lien invalide", `<p style="line-height:1.55">Ce lien de désinscription n'est pas valide. Écrivez-nous à contact@detailflow.fr.</p>`, 400)

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("t")
  const email = verifyUnsubscribeToken(token)
  if (!email || !token) return invalid()
  return page(
    "Ne plus recevoir les nouveautés ?",
    `<p>${escapeHtml(email)}</p>
<form method="post" action="/api/newsletter/unsubscribe?t=${encodeURIComponent(token)}">
<input type="hidden" name="t" value="${escapeHtml(token)}">
<button type="submit" style="background:#2f5be0;color:#fff;border:0;border-radius:999px;padding:13px 22px;font-weight:bold;font-size:15px;cursor:pointer">Me désinscrire</button>
</form>`,
  )
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  let form: FormData | null = null
  try {
    form = await request.formData()
  } catch {
    form = null
  }
  const oneClick = form?.get("List-Unsubscribe") === "One-Click"
  const token = url.searchParams.get("t") ?? (typeof form?.get("t") === "string" ? String(form?.get("t")) : null)
  const email = verifyUnsubscribeToken(token)
  if (!email) return oneClick ? new Response("invalid", { status: 400 }) : invalid()
  try {
    await unsubscribeAddress(email)
  } catch {
    console.error("[newsletter] désinscription en échec")
    return oneClick
      ? new Response("error", { status: 500 })
      : page("Un souci est survenu", "<p>Réessayez dans un instant ou écrivez-nous à contact@detailflow.fr.</p>", 500)
  }
  if (oneClick) return new Response("ok", { status: 200 })
  return page(
    "C'est fait.",
    `<p style="line-height:1.55">Vous ne recevrez plus les nouveautés DetailFlow. Les e-mails liés à vos réservations ne changent pas.</p>`,
  )
}
