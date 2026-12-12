/**
 * L109 — E-mail « Les nouveautés DetailFlow » au modèle « ticket » (aperçu validé :
 * docs/lots/apercus/L109-ticket-nouveautes.html) : HTML en tables et styles en ligne
 * (aucune image, aucun script) + texte brut. Pied légal tiré de config/legal.ts.
 * Aucun texte libre non échappé.
 */

import { legalConfig } from "@/config/legal"
import { siteConfig } from "@/config/site"
import { MAX_ROWS_PER_TICKET } from "./news"

export type NewsletterItem = {
  title: string
  body: string
  section?: string
  kind?: "new" | "improved"
  where?: string
  href?: string
  cta?: string
  /** L169 : bloc « Flow s'occupe de ça » du conseil de la semaine. */
  flowTitle?: string
  flowBody?: string
  feature?: "flow" | "expense_management"
  zeroMin?: boolean
  /** L169 : contenu figé hors nouveautés (absent = ligne de nouveauté). */
  block?: "advice" | "partner"
  /** L169 : code d'une offre partenaire (`title` = produit, `body` = partenaire, `href` = lien). */
  code?: string
}

export type NewsletterRenderInput = {
  /** Lignes de CE ticket (voir `ticketParts`). */
  items: NewsletterItem[]
  kind: "account" | "prospect"
  source: string | null
  unsubscribeUrl: string
  baseUrl?: string
  /** Numéro de campagne (« RELEVÉ N° 001 »). */
  reportNumber?: number
  date?: Date
  /** Nom de l'entreprise du compte (« POUR : … »). */
  companyName?: string | null
  part?: { index: number; total: number }
  /** L169 : conseil de la semaine (« 01 ASTUCE TERRAIN », ticket 1/2 seulement). « Flow s'occupe de ça » : comptes seulement. */
  advice?: NewsletterItem | null
  /** L169 : « CODE PARTENAIRE » (comptes seulement, ticket 1/2). */
  offers?: NewsletterItem[]
}

// À rebrancher sur lib/brand.ts après l'intégration de main (absent de cette branche).
const BRAND = { name: siteConfig.brand.name, bg: "#0B1220", edge: "#03060D", accent: "#3B82FF" }
const MONO = `"DejaVu Sans Mono","Courier New",monospace`

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim()

/** Un ticket jusqu'à 8 lignes ; au-delà, deux tickets « 1/2 » (8 lignes) et « 2/2 » (le reste). */
export function ticketParts<T>(items: readonly T[]): T[][] {
  return items.length <= MAX_ROWS_PER_TICKET ? [[...items]] : [items.slice(0, MAX_ROWS_PER_TICKET), items.slice(MAX_ROWS_PER_TICKET)]
}

export function newsletterSubject(items: NewsletterItem[], part?: { index: number; total: number }): string {
  const n = items.length
  // L169 : ticket du mardi sans nouveauté (conseil seul).
  if (!n) return `Votre ticket ${BRAND.name} : le conseil de la semaine`
  const base = `Vos nouveautés ${BRAND.name} : ${n} nouveauté${n > 1 ? "s" : ""}`
  return oneLine(part && part.total > 1 ? `${base} (${part.index}/${part.total})` : base)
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
  if (kind === "account") return "Vous recevez ce relevé car vous avez un compte DetailFlow."
  return `Vous recevez ce relevé parce que vous êtes un professionnel du detailing et que nous avons votre adresse (source : ${oneLine(source || "liste de contacts professionnels")}).`
}

function ticketDate(date: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  )
  return `${String(p.weekday).replace(/\.$/, "").toUpperCase()}. ${p.day}/${p.month}/${p.year}`
}

export function renderNewsletter(input: NewsletterRenderInput): { subject: string; html: string; text: string } {
  const base = (input.baseUrl ?? siteBaseUrl()).replace(/\/+$/, "")
  const account = input.kind === "account"
  const number = String(input.reportNumber ?? 0).padStart(3, "0")
  const when = ticketDate(input.date ?? new Date())
  const forWho = account ? oneLine(input.companyName ?? "") || "votre entreprise" : "professionnel du detailing"
  const part = input.part && input.part.total > 1 ? input.part : undefined
  const subject = newsletterSubject(input.items, part)
  const reason = receptionReason(input.kind, input.source)
  const footer = legalFooterLine()
  const openUrl = account ? `${base}/admin/login` : `${base}/nouveautes`
  const openLabel = account ? "OUVRIR MON ESPACE DETAILFLOW" : "VOIR LES NOUVEAUTÉS"
  const advice = !part || part.index === 1 ? (input.advice ?? null) : null
  // Les nouveautés sont numérotées après le conseil et les codes partenaires.
  const offers = account ? (input.offers ?? []) : []
  const offset = (input.advice ? 1 : 0) + (offers.length ? 1 : 0)
  const partners = !part || part.index === 1 ? offers : []
  const partnerNum = input.advice ? "02" : "01"
  const newCount = input.items.filter((i) => i.kind !== "improved").length
  const upCount = input.items.length - newCount
  const summary = [
    newCount ? `${newCount} nouvelle${newCount > 1 ? "s" : ""} fonction${newCount > 1 ? "s" : ""}` : "",
    upCount ? `${upCount} amélioration${upCount > 1 ? "s" : ""}` : "",
  ]
    .filter(Boolean)
    .join(", ")
  const pay = account ? "Montant à payer : 0 €, tout est inclus dans votre abonnement." : "Montant à payer : 0 €."
  // Après un conseil ou des codes, les nouveautés forment une section numérotée (leurs lignes ne le sont plus).
  const newsNum = offset && input.items.length ? String(offset + 1).padStart(2, "0") : null

  const rows = input.items.map((i, idx) => ({
    num: String(idx + 1 + (part ? (part.index - 1) * MAX_ROWS_PER_TICKET : 0)).padStart(2, "0"),
    section: oneLine(i.section ?? "Nouveauté").toUpperCase(),
    label: i.kind === "improved" ? "AMÉLIORÉ" : "NOUVEAU",
    improved: i.kind === "improved",
    title: oneLine(i.title),
    body: oneLine(i.body),
    where: i.where ? oneLine(i.where) : null,
    url: `${base}${i.href && i.href.startsWith("/") ? i.href : "/nouveautes"}`,
    cta: oneLine(i.cta ?? "En savoir plus").toUpperCase(),
  }))

  const cut = `<tr><td style="padding:18px 0 0;border-top:1px dashed #2A3956;font-size:0;line-height:0">&nbsp;</td></tr>`
  const adviceFlow = Boolean(advice && account && advice.flowTitle && advice.flowBody)
  const adviceUrl = advice?.href?.startsWith("/") ? `${base}${advice.href}` : `${base}/admin/login`
  const adviceCta = oneLine(advice?.cta ?? "Ouvrir mon espace").toUpperCase()
  const adviceBlock = advice
    ? `<tr><td style="padding:0 0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:0 0 12px;font:700 12px ${MONO};letter-spacing:.14em;color:#ffffff"><span style="background:${BRAND.accent};color:#ffffff;padding:2px 8px">01</span>&nbsp; ASTUCE TERRAIN</td></tr>
<tr><td style="font:700 14px ${MONO};color:#ffffff">${escapeHtml(oneLine(advice.title))}</td></tr>
<tr><td style="padding:8px 0 14px;font:12.5px/1.75 ${MONO};letter-spacing:.02em;color:#A9B7D0">${escapeHtml(advice.body).replace(/\r?\n/g, "<br>")}</td></tr>${
        adviceFlow
          ? `
<tr><td style="padding:0 0 6px;font:700 12px ${MONO};letter-spacing:.1em;color:#7FB0FF">FLOW S'OCCUPE DE ÇA</td></tr>
<tr><td style="font:700 13px ${MONO};color:#ffffff">${escapeHtml(oneLine(advice.flowTitle ?? ""))}</td></tr>
<tr><td style="padding:6px 0 8px;font:12.5px/1.75 ${MONO};color:#A9B7D0">${escapeHtml(advice.flowBody ?? "")}</td></tr>${
              advice.where
                ? `
<tr><td style="padding:0 0 8px;font:11.5px ${MONO};color:#7F8FAD">Où : <span style="color:#C8D4EA">${escapeHtml(oneLine(advice.where))}</span></td></tr>`
                : ""
            }
<tr><td><a class="cta" href="${escapeHtml(adviceUrl)}" style="display:inline-block;text-align:center;background:${BRAND.accent};color:#ffffff;font:800 13px Arial,Helvetica,sans-serif;padding:14px 20px;text-decoration:none">${escapeHtml(adviceCta)}</a></td></tr>${
              advice.zeroMin
                ? `
<tr><td style="padding:10px 0 0;font:11.5px ${MONO};letter-spacing:.1em;color:#C8D4EA">Temps passé de votre côté : 0 min</td></tr>`
                : ""
            }`
          : ""
      }
</table></td></tr>`
    : ""
  const partnerBlock = partners.length
    ? `<tr><td style="padding:0 0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:0 0 12px;font:700 12px ${MONO};letter-spacing:.14em;color:#ffffff"><span style="background:${BRAND.accent};color:#ffffff;padding:2px 8px">${partnerNum}</span>&nbsp; CODE PARTENAIRE</td></tr>${partners
        .map(
          (o) => `
<tr><td style="font:700 13px ${MONO};color:#ffffff">${escapeHtml(oneLine(o.body))} · ${escapeHtml(oneLine(o.title))}</td></tr>
<tr><td style="padding:6px 0 14px;font:12.5px/1.75 ${MONO};color:#A9B7D0">Code : <span style="color:#ffffff">${escapeHtml(oneLine(o.code ?? ""))}</span> · <a href="${escapeHtml(o.href ?? "")}" style="color:#ffffff">Voir l'offre</a></td></tr>`,
        )
        .join("")}
</table></td></tr>`
    : ""
  const badge = (n: string) => `<span style="background:${BRAND.accent};color:#ffffff;padding:2px 8px">${n}</span>&nbsp; `
  const newsTitle = newsNum
    ? `<tr><td style="padding:0 0 16px;font:700 12px ${MONO};letter-spacing:.14em;color:#ffffff">${badge(newsNum)}NOUVEAUTÉS</td></tr>\n`
    : ""
  const block =
    adviceBlock +
    partnerBlock +
    newsTitle +
    rows
    .map(
      (r) => `<tr><td style="padding:0 0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:0 0 12px;font:700 12px ${MONO};letter-spacing:.14em;color:#ffffff">${newsNum ? "" : badge(r.num)}${escapeHtml(r.section)}</td><td align="right" style="padding:0 0 12px;font:10px ${MONO};letter-spacing:.1em"><span style="border:1px solid ${r.improved ? "#1F6B4B" : "#2E5BB8"};color:${r.improved ? "#5FD3A0" : "#7FB0FF"};padding:2px 6px">${r.label}</span></td></tr>
<tr><td style="font:700 14px ${MONO};color:#ffffff">${escapeHtml(r.title)}</td><td align="right" style="font:14px ${MONO};color:#DCE6F7">Inclus</td></tr>
<tr><td colspan="2" style="padding:8px 0 6px;font:12.5px/1.75 ${MONO};letter-spacing:.02em;color:#A9B7D0">${escapeHtml(r.body)}</td></tr>${
        r.where
          ? `\n<tr><td colspan="2" style="padding:0 0 8px;font:11.5px ${MONO};color:#7F8FAD">Où : <span style="color:#C8D4EA">${escapeHtml(r.where)}</span></td></tr>`
          : ""
      }
<tr><td colspan="2"><a href="${escapeHtml(r.url)}" style="font:12.5px ${MONO};letter-spacing:.1em;color:#ffffff;text-decoration:underline">→ ${escapeHtml(r.cta)}</a></td></tr>
</table></td></tr>`,
    )
    .join("\n")

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title><style>@media (max-width:480px){.cta{display:block!important}}</style></head>
<body style="margin:0;padding:0;background:${BRAND.edge};color:#DCE6F7;font-family:${MONO}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.edge}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${BRAND.bg};border-top:2px dashed #2A3956;border-bottom:2px dashed #2A3956"><tr><td style="padding:34px 26px 30px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="font:800 26px Arial,Helvetica,sans-serif;color:#ffffff">Detail<span style="color:${BRAND.accent}">Flow</span></td></tr>
<tr><td align="center" style="padding:10px 0 22px;font:13px/1.6 ${MONO};color:#C8D4EA">${input.items.length ? "Les nouveautés de votre espace" : "Le conseil de la semaine"}<br>${input.items.length ? "qui se lisent en un coup d'œil" : "pour gagner du temps"}${part ? `<br>Relevé ${part.index}/${part.total}` : ""}</td></tr>
<tr><td style="font:11.5px/2 ${MONO};letter-spacing:.08em;color:#9FB0CE">RELEVÉ N° ${number} &nbsp;·&nbsp; ${escapeHtml(when)}<br>DE LA PART DE : ${escapeHtml(BRAND.name.toUpperCase())}<br>POUR : ${escapeHtml(forWho.toUpperCase())}</td></tr>
${cut}
<tr><td style="font-size:0;line-height:18px">&nbsp;</td></tr>
${block}
${cut}
${input.items.length ? `<tr><td style="padding:18px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font:800 19px/1.3 Arial,Helvetica,sans-serif;color:#ffffff">TOTAL${part ? ` ${part.index}/${part.total}` : " CETTE<br>SEMAINE"}</td><td align="right"><span style="background:${BRAND.accent};color:#ffffff;font:700 16px ${MONO};padding:4px 10px">${input.items.length} nouveauté${input.items.length > 1 ? "s" : ""}</span></td></tr></table></td></tr>
<tr><td style="padding:8px 0 0;font:11.5px/1.7 ${MONO};color:#9FB0CE">${escapeHtml(summary)}.<br>${escapeHtml(pay)}</td></tr>` : ""}
<tr><td style="padding:22px 0 8px"><a href="${escapeHtml(openUrl)}" style="display:block;text-align:center;background:#ffffff;color:${BRAND.bg};font:800 14px Arial,Helvetica,sans-serif;padding:14px;text-decoration:none;letter-spacing:.02em">${openLabel}</a></td></tr>
${cut}
${adviceFlow ? `<tr><td align="center" style="padding:18px 0 0;font:11.5px/2 ${MONO};letter-spacing:.1em;color:#C8D4EA">FLOW VOUS FAIT GAGNER TANT DE TEMPS</td></tr>\n` : ""}<tr><td align="center" style="padding:18px 0 0;font:11.5px/2 ${MONO};letter-spacing:.18em;color:#9FB0CE">MERCI DE TRAVAILLER AVEC NOUS<br>À MARDI PROCHAIN</td></tr>
<tr><td align="center" style="padding:12px 0 0;font:10.5px/1.7 ${MONO};color:#7686A3">Une question ? Répondez à cet e-mail.<br>${escapeHtml(reason)}<br><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#9FB0CE">Me désinscrire en un clic</a><br>${escapeHtml(footer)}</td></tr>
</table></td></tr></table></td></tr></table></body></html>`

  const text = [
    `${BRAND.name.toUpperCase()}${part ? ` — relevé ${part.index}/${part.total}` : ""}`,
    input.items.length ? "Les nouveautés de votre espace qui se lisent en un coup d'œil" : "Le conseil de la semaine pour gagner du temps",
    "",
    `RELEVÉ N° ${number} · ${when}`,
    `DE LA PART DE : ${BRAND.name.toUpperCase()}`,
    `POUR : ${forWho.toUpperCase()}`,
    "",
    "----------------------------------------",
    "",
    ...(advice
      ? [
          "01 ASTUCE TERRAIN",
          oneLine(advice.title),
          advice.body,
          ...(adviceFlow
            ? ["", "FLOW S'OCCUPE DE ÇA", oneLine(advice.flowTitle ?? ""), advice.flowBody ?? "", ...(advice.where ? [`Où : ${oneLine(advice.where)}`] : []), `→ ${adviceCta} : ${adviceUrl}`, ...(advice.zeroMin ? ["Temps passé de votre côté : 0 min"] : [])]
            : []),
          "",
        ]
      : []),
    ...(partners.length
      ? [`${partnerNum} CODE PARTENAIRE`, ...partners.map((o) => `${oneLine(o.body)} · ${oneLine(o.title)} : code ${oneLine(o.code ?? "")} (${o.href ?? ""})`), ""]
      : []),
    ...(newsNum ? [`${newsNum} NOUVEAUTÉS`, ""] : []),
    ...rows.flatMap((r) => [
      `${newsNum ? "" : `${r.num} `}${r.section} [${r.label}]`,
      `${r.title} — Inclus`,
      r.body,
      ...(r.where ? [`Où : ${r.where}`] : []),
      `→ ${r.cta} : ${r.url}`,
      "",
    ]),
    "----------------------------------------",
    ...(input.items.length ? [`TOTAL : ${input.items.length} nouveauté${input.items.length > 1 ? "s" : ""}`, `${summary}.`, pay, ""] : []),
    `${openLabel} : ${openUrl}`,
    "",
    ...(adviceFlow ? ["FLOW VOUS FAIT GAGNER TANT DE TEMPS", ""] : []),
    "MERCI DE TRAVAILLER AVEC NOUS — À MARDI PROCHAIN",
    "",
    "--",
    "Une question ? Répondez à cet e-mail.",
    footer,
    reason,
    `Me désinscrire en un clic : ${input.unsubscribeUrl}`,
  ].join("\n")

  return { subject, html, text }
}

export type TicketRenderInput = {
  type: "campagne"
  item: NewsletterItem
  subject: string
  unsubscribeUrl: string
  baseUrl?: string
  /** Numéro de campagne. */
  reportNumber?: number
  date?: Date
  companyName?: string | null
}

/** L169 — Ticket de campagne (message saisi par le super-admin) : comptes uniquement, même pied et désinscription que les nouveautés. */
export function renderTicket(input: TicketRenderInput): { subject: string; html: string; text: string } {
  const base = (input.baseUrl ?? siteBaseUrl()).replace(/\/+$/, "")
  const number = String(input.reportNumber ?? 0).padStart(3, "0")
  const when = ticketDate(input.date ?? new Date())
  const forWho = oneLine(input.companyName ?? "") || "votre entreprise"
  const subject = oneLine(input.subject)
  const reason = receptionReason("account", null)
  const footer = legalFooterLine()
  const i = input.item
  const href = i.href ?? "/admin/login"
  const url = href.startsWith("/") ? `${base}${href}` : href
  const cta = oneLine(i.cta ?? "Ouvrir mon espace").toUpperCase()
  const title = "Un message de l'équipe DetailFlow"
  const head = "MESSAGE"
  const closing = "MERCI DE TRAVAILLER AVEC NOUS"
  const label = (n: string, t: string) =>
    `<tr><td style="padding:0 0 12px;font:700 12px ${MONO};letter-spacing:.14em;color:#ffffff"><span style="background:${BRAND.accent};color:#ffffff;padding:2px 8px">${n}</span>&nbsp; ${escapeHtml(t)}</td></tr>`
  const cut = `<tr><td style="padding:18px 0 0;border-top:1px dashed #2A3956;font-size:0;line-height:0">&nbsp;</td></tr>`
  const link = `<a href="${escapeHtml(url)}" style="font:12.5px ${MONO};letter-spacing:.1em;color:#ffffff;text-decoration:underline">→ ${escapeHtml(cta)}</a>`
  const bodyHtml = (t: string) =>
    `<tr><td style="padding:8px 0 14px;font:12.5px/1.75 ${MONO};letter-spacing:.02em;color:#A9B7D0">${escapeHtml(t).replace(/\r?\n/g, "<br>")}</td></tr>`
  const blocks = `<tr><td style="padding:0 0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${label("01", "MESSAGE")}
<tr><td style="font:700 14px ${MONO};color:#ffffff">${escapeHtml(oneLine(i.title))}</td></tr>${bodyHtml(i.body)}<tr><td>${link}</td></tr></table></td></tr>`

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.edge};color:#DCE6F7;font-family:${MONO}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.edge}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${BRAND.bg};border-top:2px dashed #2A3956;border-bottom:2px dashed #2A3956"><tr><td style="padding:34px 26px 30px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="font:800 26px Arial,Helvetica,sans-serif;color:#ffffff">Detail<span style="color:${BRAND.accent}">Flow</span></td></tr>
<tr><td align="center" style="padding:10px 0 22px;font:13px/1.6 ${MONO};color:#C8D4EA">${title}</td></tr>
<tr><td style="font:11.5px/2 ${MONO};letter-spacing:.08em;color:#9FB0CE">${head} N° ${number} &nbsp;·&nbsp; ${escapeHtml(when)}<br>DE LA PART DE : ${escapeHtml(BRAND.name.toUpperCase())}<br>POUR : ${escapeHtml(forWho.toUpperCase())}</td></tr>
${cut}
<tr><td style="font-size:0;line-height:18px">&nbsp;</td></tr>
${blocks}
${cut}
<tr><td align="center" style="padding:18px 0 0;font:11.5px/2 ${MONO};letter-spacing:.18em;color:#9FB0CE">${closing}</td></tr>
<tr><td align="center" style="padding:12px 0 0;font:10.5px/1.7 ${MONO};color:#7686A3">Une question ? Répondez à cet e-mail.<br>${escapeHtml(reason)}<br><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#9FB0CE">Me désinscrire en un clic</a><br>${escapeHtml(footer)}</td></tr>
</table></td></tr></table></td></tr></table></body></html>`

  const text = [
    BRAND.name.toUpperCase(),
    "Un message de l'équipe DetailFlow",
    "",
    `${head} N° ${number} · ${when}`,
    `DE LA PART DE : ${BRAND.name.toUpperCase()}`,
    `POUR : ${forWho.toUpperCase()}`,
    "",
    "----------------------------------------",
    "",
    "01 MESSAGE",
    oneLine(i.title),
    i.body,
    `→ ${cta} : ${url}`,
    "",
    "----------------------------------------",
    closing,
    "",
    "--",
    "Une question ? Répondez à cet e-mail.",
    footer,
    reason,
    `Me désinscrire en un clic : ${input.unsubscribeUrl}`,
  ].join("\n")

  return { subject, html, text }
}
