import { verifyFlowOptOutToken } from "@/lib/flow/automation/unsubscribe"
import { flowSchemaReady, recordOptOut } from "@/lib/flow/automation/store"

export const dynamic = "force-dynamic"

/**
 * Désinscription des relances et offres Flow (L130), lien présent dans chaque
 * relance et offre de saison.
 *
 * `c` (entreprise) et `k` (clé du contact) ne sont acceptés que si le jeton `t`
 * (HMAC) est valide : impossible de viser une autre entreprise ou un autre client.
 * GET  : aucune écriture (les antispams visitent les liens) ; page de confirmation
 *        avec un bouton qui poste vers la même URL.
 * POST : revérifie le jeton puis enregistre (idempotent, même réponse).
 * Aucun script, aucun asset externe, aucun log du jeton ni du contact.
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

function parseSignedLink(url: URL): { companyId: number; contact: string } | null {
  const companyId = Number(url.searchParams.get("c"))
  const contact = (url.searchParams.get("k") ?? "").trim()
  const token = url.searchParams.get("t")
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || !Number.isInteger(companyId) || companyId <= 0 || !contact || contact.length > 260 || !token) return null
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null
  if (!verifyFlowOptOutToken(companyId, contact, token, secret)) return null
  return { companyId, contact }
}

export async function GET(request: Request) {
  if (!parseSignedLink(new URL(request.url))) return invalidLink()
  return page(
    "Messages de suivi",
    `${paragraph("Confirmez que vous ne souhaitez plus recevoir de rappels d’entretien ni d’offres de la part de ce professionnel.")}
<form method="post" style="margin-top:20px;">
<button type="submit" style="min-height:48px;padding:10px 20px;border:0;border-radius:999px;background:#0f172a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">Ne plus recevoir ces messages</button>
</form>`,
    200,
  )
}

export async function POST(request: Request) {
  const link = parseSignedLink(new URL(request.url))
  if (!link) return invalidLink()
  try {
    if (!(await flowSchemaReady())) throw new Error("schema")
    await recordOptOut(link.companyId, link.contact)
  } catch {
    console.error("[flow/unsubscribe] record_failed", { companyId: link.companyId })
    return page("Enregistrement impossible", paragraph("Votre demande n’a pas pu être enregistrée. Réessayez plus tard."), 503)
  }
  return page("Préférence enregistrée", paragraph("Votre préférence a bien été enregistrée."), 200)
}
