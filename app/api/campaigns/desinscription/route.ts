import { resolveSignedRecipient, unsubscribeSigned } from "@/lib/campaigns/store"

export const dynamic = "force-dynamic"

/**
 * L90 — Désinscription des campagnes (lien présent dans chaque e-mail et SMS).
 *
 * Le lien porte `r` (référence aléatoire du destinataire) et `t` (jeton HMAC lié
 * à l'usage, au tenant de la ligne et à la référence) : impossible de viser un
 * autre tenant ou un autre contact.
 *
 * GET  : AUCUNE écriture (les antispams visitent les liens). Page de confirmation ;
 *        le formulaire sans `action` poste vers la même URL.
 * POST : revérifie le jeton puis enregistre la désinscription (e-mail et téléphone
 *        du contact, toutes les campagnes de ce professionnel). Idempotent.
 *
 * Aucun script ni ressource externe, aucun log du jeton ni du contact.
 */

const SECURITY_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function page(title: string, body: string, status: number): Response {
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title></head>
<body style="margin:0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#f1f5f9;color:#0f172a;">
<main style="max-width:480px;margin:12vh auto;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;text-align:center;">
<h1 style="font-size:18px;margin:0 0 12px;">${title}</h1>
${body}
</main></body></html>`
  return new Response(html, { status, headers: SECURITY_HEADERS })
}

function paragraph(text: string): string {
  return `<p style="font-size:14px;line-height:1.6;color:#475569;margin:0;">${text}</p>`
}

function invalidLink(): Response {
  return page("Lien invalide", paragraph("Ce lien de désinscription est incomplet ou n’a pas pu être vérifié."), 400)
}

function params(request: Request) {
  const url = new URL(request.url)
  return { ref: url.searchParams.get("r"), token: url.searchParams.get("t") }
}

export async function GET(request: Request) {
  const { ref, token } = params(request)
  if (!(await resolveSignedRecipient("u", ref, token))) return invalidLink()
  return page(
    "Se désinscrire",
    `${paragraph("Confirmez que vous ne souhaitez plus recevoir de messages promotionnels (e-mail et SMS) de la part de ce professionnel.")}
<form method="post" style="margin-top:20px;">
<button type="submit" style="min-height:44px;padding:10px 20px;border:0;border-radius:999px;background:#0f172a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">Ne plus recevoir ces messages</button>
</form>`,
    200,
  )
}

export async function POST(request: Request) {
  const { ref, token } = params(request)
  const res = await unsubscribeSigned(ref, token)
  if (!res.ok) return invalidLink()
  const who = res.companyName ? ` de ${escapeHtml(res.companyName)}` : ""
  return page("Désinscription enregistrée", paragraph(`Vous ne recevrez plus de messages promotionnels${who}.`), 200)
}
