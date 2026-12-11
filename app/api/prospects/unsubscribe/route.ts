import { normalizeProspectEmail, verifyProspectOptOutToken } from "@/lib/prospection/unsubscribe"
import { prospectionSchemaReady, recordProspectOptOut } from "@/lib/prospection/store"

export const dynamic = "force-dynamic"

/**
 * L121 — désinscription des relances de prospection (lien présent dans chaque
 * relance). `c` (entreprise) et `k` (e-mail) ne sont acceptés que si le jeton
 * `t` (HMAC) est valide : impossible de viser une autre entreprise ou adresse.
 * GET  : aucune écriture (les antispams visitent les liens) ; page avec un
 *        bouton qui poste vers la même URL.
 * POST : revérifie le jeton puis enregistre (idempotent, même réponse).
 * Aucun script, aucun asset externe, aucun log du jeton ni de l'adresse.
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

function parseSignedLink(url: URL): { companyId: number; email: string } | null {
  const companyId = Number(url.searchParams.get("c"))
  const raw = url.searchParams.get("k") ?? ""
  const email = normalizeProspectEmail(raw)
  const token = url.searchParams.get("t")
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || !Number.isInteger(companyId) || companyId <= 0 || !email || email.length > 254 || email !== raw || !token) return null
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null
  if (!verifyProspectOptOutToken(companyId, email, token, secret)) return null
  return { companyId, email }
}

export async function GET(request: Request) {
  if (!parseSignedLink(new URL(request.url))) return invalidLink()
  return page(
    "Messages de ce professionnel",
    `${paragraph("Confirmez que vous ne souhaitez plus recevoir d’e-mails de ce professionnel.")}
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
    if (!(await prospectionSchemaReady())) throw new Error("schema")
    await recordProspectOptOut(link.companyId, link.email)
  } catch {
    console.error("[prospects/unsubscribe] record_failed", { companyId: link.companyId })
    return page("Enregistrement impossible", paragraph("Votre demande n’a pas pu être enregistrée. Réessayez plus tard."), 503)
  }
  return page("Préférence enregistrée", paragraph("Votre préférence a bien été enregistrée. Vous ne recevrez plus de relance de ce professionnel."), 200)
}
