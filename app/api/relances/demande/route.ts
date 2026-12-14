import { sendEmail } from "@/lib/email/send"
import { superAdminCopyList } from "@/lib/newsletter/campaign"
import { escapeHtml } from "@/lib/newsletter/template"
import { verifyFillToken } from "@/lib/newsletter/token"
import { recordFillRequest } from "@/lib/relances/store"

export const dynamic = "force-dynamic"

/**
 * L168 — « Oui, remplis-les pour moi », sans connexion.
 * GET (lien de l'e-mail) : page avec UN bouton, n'écrit rien (les antivirus
 * suivent les liens). POST : enregistre la demande et prévient Clément une fois.
 * Seul un jeton HMAC valide et non expiré permet d'agir.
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

const text = (s: string) => `<p style="font-size:16px;line-height:1.55">${escapeHtml(s)}</p>`
const invalid = () => page("Lien expiré", text("Réponds simplement à l'e-mail avec ta grille de prix : on s'en occupe."), 400)

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("t")
  if (!verifyFillToken(token)) return invalid()
  return page(
    "On remplit tes prestations ?",
    `${text("Confirme, et Clément te recontacte pour récupérer ta grille de prix.")}
<form method="post" action="/api/relances/demande?t=${encodeURIComponent(token!)}">
<button type="submit" style="width:100%;min-height:52px;background:#2f5be0;color:#fff;border:0;border-radius:12px;font-weight:bold;font-size:17px;cursor:pointer">Oui, remplis-les pour moi</button>
</form>`,
  )
}

export async function POST(request: Request) {
  const companyId = verifyFillToken(new URL(request.url).searchParams.get("t"))
  if (!companyId) return invalid()
  try {
    const company = await recordFillRequest(companyId)
    const to = superAdminCopyList()
    if (company) {
      const notified =
        to.length > 0 &&
        (
          await sendEmail({
            to,
            subject: `Demande : remplir les prestations de ${company.name}`,
            html: text(`${company.name} demande qu'on remplisse ses prestations. Sa fiche est dans le super-admin, onglet « À relancer ».`),
            ...(company.email ? { replyTo: company.email } : {}),
          })
        ).ok
      // La demande reste visible dans le super-admin : on note seulement que l'alerte n'est pas partie.
      if (!notified) console.error("[relances] demande sans e-mail au super-admin", { companyId })
    }
  } catch {
    console.error("[relances] demande non enregistrée", { companyId })
    return page("Un souci est survenu", text("Réessaie dans un instant ou réponds à l'e-mail."), 500)
  }
  return page("C'est noté", text("C'est noté, Clément te recontacte aujourd'hui."))
}
