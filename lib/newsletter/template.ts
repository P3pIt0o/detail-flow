/**
 * L109 — E-mail « Les nouveautés DetailFlow » : HTML sobre sans image + texte brut.
 * Pied légal tiré de config/legal.ts. Aucun texte libre non échappé.
 */

import { legalConfig } from "@/config/legal"
import { siteConfig } from "@/config/site"

export type NewsletterItem = { title: string; body: string }

export type NewsletterRenderInput = {
  items: NewsletterItem[]
  firstName: string | null
  kind: "account" | "prospect"
  source: string | null
  unsubscribeUrl: string
  baseUrl?: string
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim()

export function newsletterSubject(items: NewsletterItem[]): string {
  const title = items[0]?.title ?? ""
  // Initiale en minuscule après « Nouveau : », sauf nom propre à majuscule interne (DetailFlow, SMS).
  const firstWord = title.split(/\s/)[0] ?? ""
  const keep = /\p{Lu}/u.test(firstWord.slice(1))
  return oneLine(`Nouveau : ${keep ? title : title.charAt(0).toLowerCase() + title.slice(1)}`).slice(0, 150)
}

export function siteBaseUrl(): string {
  return siteConfig.seo.url.replace(/\/+$/, "")
}

export function legalFooterLine(): string {
  const parts = [
    legalConfig.brandName,
    [legalConfig.legalBusinessName, "entrepreneur individuel"].filter(Boolean).join(", "),
    legalConfig.addressLine,
  ]
  return `${parts.join(" — ")} · SIREN ${legalConfig.siren}`
}

export function receptionReason(kind: "account" | "prospect", source: string | null): string {
  if (kind === "account") return "Vous recevez ce message parce que vous avez un compte DetailFlow."
  return `Vous recevez ce message parce que vous êtes un professionnel du detailing et que nous avons votre adresse (source : ${oneLine(source || "liste de contacts professionnels")}).`
}

export function renderNewsletter(input: NewsletterRenderInput): { subject: string; html: string; text: string } {
  const base = (input.baseUrl ?? siteBaseUrl()).replace(/\/+$/, "")
  const newsUrl = `${base}/nouveautes`
  const loginUrl = `${base}/admin/login`
  const signupUrl = `${base}/demarrer`
  const hello = input.firstName ? `Bonjour ${oneLine(input.firstName)},` : "Bonjour,"
  const reason = receptionReason(input.kind, input.source)
  const footer = legalFooterLine()
  const subject = newsletterSubject(input.items)

  const blocks = input.items
    .map(
      (i) =>
        `<p style="margin:0 0 18px;font-size:15px;line-height:1.55"><strong>${escapeHtml(oneLine(i.title))}</strong><br>${escapeHtml(oneLine(i.body))}</p>`,
    )
    .join("")

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;color:#141a26;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px 20px">
<p style="margin:0 0 14px;font-size:15px">${escapeHtml(hello)}</p>
<p style="margin:0 0 20px;font-size:15px">Voici ce qui est nouveau sur DetailFlow.</p>
${blocks}
<p style="margin:26px 0;text-align:center"><a href="${escapeHtml(newsUrl)}" style="display:inline-block;background:#2f5be0;color:#ffffff;text-decoration:none;border-radius:999px;padding:13px 22px;font-weight:bold;font-size:15px">Voir les nouveautés</a></p>
<p style="margin:0 0 20px;font-size:14px"><a href="${escapeHtml(loginUrl)}" style="color:#2f5be0">Me connecter</a> · <a href="${escapeHtml(signupUrl)}" style="color:#2f5be0">Créer mon compte</a></p>
<p style="margin:0 0 24px;font-size:15px">L'équipe DetailFlow</p>
<hr style="border:0;border-top:1px solid #e3e5ec;margin:0 0 14px">
<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7385">${escapeHtml(footer)}<br>${escapeHtml(reason)}<br><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7385">Me désinscrire</a></p>
</div></body></html>`

  const text = [
    hello,
    "",
    "Voici ce qui est nouveau sur DetailFlow.",
    "",
    ...input.items.flatMap((i) => [oneLine(i.title), oneLine(i.body), ""]),
    `Voir les nouveautés : ${newsUrl}`,
    `Me connecter : ${loginUrl}`,
    `Créer mon compte : ${signupUrl}`,
    "",
    "L'équipe DetailFlow",
    "",
    "--",
    footer,
    reason,
    `Me désinscrire : ${input.unsubscribeUrl}`,
  ].join("\n")

  return { subject, html, text }
}
