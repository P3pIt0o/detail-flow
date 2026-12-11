import { recordPlatformOptOut } from "@/lib/flow/agent/outreach"
import { verifyOutreachToken } from "@/lib/flow/agent/outreach-unsubscribe"

export const dynamic = "force-dynamic"

/**
 * L137 — désinscription de la prospection Flow, COMMUNE à toute la plateforme.
 * GET : aucune écriture (les antispams visitent les liens). POST : revérifie la
 * signature puis enregistre l'empreinte de l'adresse. Aucun script, aucun log.
 */
function page(title: string, body: string, status: number): Response {
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title></head>
<body style="margin:0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#f1f5f9;color:#0f172a;">
<main style="max-width:480px;margin:12vh auto;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;text-align:center;">
<h1 style="font-size:18px;margin:0 0 12px;">${title}</h1>${body}</main></body></html>`
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  })
}

const p = (t: string) => `<p style="font-size:14px;line-height:1.6;color:#475569;margin:0;">${t}</p>`
const invalid = () => page("Lien invalide", p("Ce lien de désinscription est incomplet ou n’a pas pu être vérifié."), 400)

function hashOf(request: Request): string | null {
  const q = new URL(request.url).searchParams
  const hash = q.get("h")
  return verifyOutreachToken(hash, q.get("t")) ? hash : null
}

export async function GET(request: Request) {
  if (!hashOf(request)) return invalid()
  return page(
    "Ne plus recevoir de propositions",
    `${p("Confirmez que vous ne souhaitez plus recevoir de proposition commerciale envoyée par ce service, quel que soit le professionnel.")}
<form method="post" style="margin-top:20px;"><button type="submit" style="min-height:48px;padding:10px 20px;border:0;border-radius:999px;background:#0f172a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">Me désinscrire</button></form>`,
    200,
  )
}

export async function POST(request: Request) {
  const hash = hashOf(request)
  if (!hash) return invalid()
  try {
    await recordPlatformOptOut(hash)
  } catch {
    console.error("[flow/outreach] unsubscribe_failed")
    return page("Enregistrement impossible", p("Votre demande n’a pas pu être enregistrée. Réessayez plus tard."), 503)
  }
  return page("Préférence enregistrée", p("Vous ne recevrez plus ces propositions."), 200)
}
