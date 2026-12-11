import { parseCoachUnsubscribeLink } from "@/lib/coach/unsubscribe"
import { coachSchemaReady, stopMorningSend } from "@/lib/coach/store"

export const dynamic = "force-dynamic"

/**
 * L110 — désinscription du conseil du jour par e-mail (lien et en-tête
 * `List-Unsubscribe` de chaque e-mail).
 *
 * `c` (entreprise) et `u` (utilisateur) ne sont acceptés que si le jeton `t`
 * (HMAC, préfixe propre au coach) est valide : impossible de viser une autre
 * personne ou une autre entreprise.
 * GET  : aucune écriture (les antispams visitent les liens) ; page de
 *        confirmation avec un bouton qui poste vers la même URL.
 * POST : désinscription en un clic (RFC 8058) ; idempotent.
 * Aucun script, aucun asset externe, aucun log du jeton.
 */

const SECURITY_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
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

export async function GET(request: Request) {
  if (!parseCoachUnsubscribeLink(new URL(request.url), process.env.BETTER_AUTH_SECRET)) return invalidLink()
  return page(
    "Conseil du jour",
    `${paragraph("Confirmez que vous ne souhaitez plus recevoir le conseil du jour chaque matin. Il restera visible dans DetailFlow.")}
<form method="post" style="margin-top:20px;">
<button type="submit" style="min-height:48px;padding:10px 20px;border:0;border-radius:999px;background:#0f172a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">Ne plus recevoir le conseil du jour</button>
</form>`,
    200,
  )
}

export async function POST(request: Request) {
  const link = parseCoachUnsubscribeLink(new URL(request.url), process.env.BETTER_AUTH_SECRET)
  if (!link) return invalidLink()
  try {
    if (!(await coachSchemaReady())) throw new Error("schema")
    await stopMorningSend(link.companyId, link.userId)
  } catch {
    console.error("[coach/unsubscribe] record_failed", { companyId: link.companyId })
    return page("Enregistrement impossible", paragraph("Votre demande n’a pas pu être enregistrée. Réessayez plus tard."), 503)
  }
  return page(
    "Préférence enregistrée",
    paragraph(
      "Vous ne recevrez plus le conseil du jour chaque matin, ni notification ni e-mail. Il reste visible dans DetailFlow et vous pouvez réactiver l’envoi dans les paramètres.",
    ),
    200,
  )
}
