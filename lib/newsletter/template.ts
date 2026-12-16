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
  block?: "advice" | "partner" | "news" | "blog"
  /** L169 : code d'une offre partenaire (`title` = produit, `body` = partenaire, `href` = lien). */
  code?: string
  /** L187 : actu du detailing (`title`, `body` = résumé, `href` = lien externe) : source et « NOUVEL OUTIL » facultatif. */
  sourceName?: string
  toolName?: string
  toolText?: string
  toolHref?: string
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
  /** L175 : ligne « Ta prochaine étape », seulement pour un destinataire qui a commencé la formation. */
  formationStep?: FormationStepLine | null
  /** L169 : conseil de la semaine (« 01 ASTUCE TERRAIN », ticket 1/2 seulement). « Flow s'occupe de ça » : comptes seulement. */
  advice?: NewsletterItem | null
  /** L169 : « CODE PARTENAIRE » (comptes seulement, ticket 1/2). */
  offers?: NewsletterItem[]
  /** L187 : « L'ACTU DU DETAILING » (comptes et prospects, ticket 1/2 seulement). Absent = pas de bloc. */
  weeklyNews?: NewsletterItem | null
  /** L187 : « SUR LE BLOG » (comptes et prospects, ticket 1/2 seulement). Absent = pas de bloc. */
  blogPost?: NewsletterItem | null
}

export type FormationStepLine = { title: string; href: string }

// À rebrancher sur lib/brand.ts après l'intégration de main (absent de cette branche).
const BRAND = { name: siteConfig.brand.name, bg: "#0B1220", edge: "#03060D", accent: "#3B82FF" }
const MONO = `'DejaVu Sans Mono','Courier New',monospace`

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim()

/** L187 : seul un lien http(s) sort dans le ticket (jamais javascript:, data:…). */
function httpUrl(raw: string | undefined): string | null {
  const v = (raw ?? "").trim()
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : null
}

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
  const openButton = account ? `Ouvrir mon espace ${BRAND.name}` : "Voir les nouveautés"
  const advice = !part || part.index === 1 ? (input.advice ?? null) : null
  // L169 : les nouveautés sont numérotées après le conseil et les codes partenaires.
  const offers = account ? (input.offers ?? []) : []
  // L187 : ordre fixe 01 astuce, actu, sur le blog, codes partenaires, nouveautés ; chaque bloc présent prend le numéro suivant.
  const firstPart = !part || part.index === 1
  const weekly = input.weeklyNews ?? null
  const blogItem = input.blogPost ?? null
  const hasAdvice = Boolean(input.advice)
  const offset = (hasAdvice ? 1 : 0) + (weekly ? 1 : 0) + (blogItem ? 1 : 0) + (offers.length ? 1 : 0)
  const partners = firstPart ? offers : []
  const pad2 = (n: number) => String(n).padStart(2, "0")
  const weeklyNum = pad2((hasAdvice ? 1 : 0) + 1)
  const blogNum = pad2((hasAdvice ? 1 : 0) + (weekly ? 1 : 0) + 1)
  const partnerNum = pad2((hasAdvice ? 1 : 0) + (weekly ? 1 : 0) + (blogItem ? 1 : 0) + 1)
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
    ctaLabel: oneLine(i.cta ?? "En savoir plus"),
    ctaShort: "Voir",
  }))

  // Lien limité aux pages de la formation.
  const next = input.formationStep && /^\/formation(\/[a-z0-9-]+)*$/.test(input.formationStep.href) ? input.formationStep : null
  const nextLabel = next ? `Ta prochaine étape : ${oneLine(next.title)}` : ""

  const SANS = "Helvetica,Arial,sans-serif"
  const INK = BRAND.bg
  const GREY = "#4B5563"
  const SOFT = "#5B667A"
  const BLUE = "#1F6BFF"
  const featured = !part || part.index === 1 ? rows[0] : null
  const listRows = featured ? rows.slice(1) : rows
  const cut = `<tr><td style="padding:20px 0 0;border-top:2px dashed #D5DCE6;font-size:0;line-height:0">&nbsp;</td></tr>`
  const whereLine = (r: (typeof rows)[number], cta: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:8px 0 0;font:12.5px ${SANS};color:${SOFT}">${
      r.where ? `Où : <span style="color:${INK};font-weight:600">${escapeHtml(r.where)}</span>` : "&nbsp;"
    }</td><td align="right" style="padding:8px 0 0;white-space:nowrap"><a href="${escapeHtml(r.url)}" style="font:700 13px ${SANS};color:${BLUE};text-decoration:none">${escapeHtml(cta)} →</a></td></tr></table>`
  const tag = (r: (typeof rows)[number]) =>
    `<span style="font:700 10.5px ${MONO};letter-spacing:.1em;padding:3px 6px;background:${r.improved ? "#E6F6EE" : "#EAF1FF"};color:${r.improved ? "#14804A" : BLUE}">${r.label}</span>`
  const featuredBlock = featured
    ? `<tr><td style="padding:0 0 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};border-radius:14px"><tr><td style="padding:18px 18px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 11px ${MONO};letter-spacing:.14em;color:#7FB0FF">${newsNum ? "" : `<span style="background:${BRAND.accent};color:#ffffff;padding:2px 7px">${featured.num}</span>&nbsp; `}À ESSAYER EN PREMIER · ${featured.label}</td></tr>
<tr><td style="padding:10px 0 6px;font:800 21px/1.2 ${SANS};color:#ffffff">${escapeHtml(featured.title)}</td></tr>
<tr><td style="font:14.5px/1.5 ${SANS};color:#C8D4EA">${escapeHtml(featured.body)}</td></tr>${
        featured.where ? `\n<tr><td style="padding:8px 0 0;font:12.5px ${SANS};color:#9FB0CE">Où : <span style="color:#ffffff;font-weight:600">${escapeHtml(featured.where)}</span></td></tr>` : ""
      }
<tr><td style="padding:14px 0 0"><a href="${escapeHtml(featured.url)}" style="display:block;text-align:center;background:${BLUE};color:#ffffff;font:700 15px ${SANS};padding:13px;border-radius:10px;text-decoration:none">${escapeHtml(featured.ctaLabel)}</a></td></tr>
</table></td></tr></table></td></tr>`
    : ""
  const badge = (n: string) => `<span style="background:${BRAND.accent};color:#ffffff;padding:2px 7px">${n}</span>&nbsp; `
  const adviceFlow = Boolean(advice && account && advice.flowTitle && advice.flowBody)
  const adviceUrl = advice?.href?.startsWith("/") ? `${base}${advice.href}` : `${base}/admin/login`
  const adviceCta = oneLine(advice?.cta ?? "Ouvrir mon espace").toUpperCase()
  const sectionTitle = (n: string, t: string) =>
    `<tr><td style="padding:18px 0 10px;font:700 11px ${MONO};letter-spacing:.14em;color:${INK}">${badge(n)}${t}</td></tr>`
  const adviceBlock = advice
    ? `${sectionTitle("01", "ASTUCE TERRAIN")}
<tr><td style="font:700 16.5px/1.3 ${SANS};color:${INK}">${escapeHtml(oneLine(advice.title))}</td></tr>
<tr><td style="padding:4px 0 10px;font:14.5px/1.5 ${SANS};color:${GREY}">${escapeHtml(advice.body).replace(/\r?\n/g, "<br>")}</td></tr>${
        adviceFlow
          ? `
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};border-radius:14px"><tr><td style="padding:16px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 11px ${MONO};letter-spacing:.1em;color:#7FB0FF">FLOW S'OCCUPE DE ÇA</td></tr>
<tr><td style="padding:8px 0 0;font:700 16px/1.3 ${SANS};color:#ffffff">${escapeHtml(oneLine(advice.flowTitle ?? ""))}</td></tr>
<tr><td style="padding:6px 0 0;font:14.5px/1.5 ${SANS};color:#C8D4EA">${escapeHtml(advice.flowBody ?? "")}</td></tr>${
              advice.where
                ? `
<tr><td style="padding:8px 0 0;font:12.5px ${SANS};color:#9FB0CE">Où : <span style="color:#ffffff;font-weight:600">${escapeHtml(oneLine(advice.where))}</span></td></tr>`
                : ""
            }
<tr><td style="padding:14px 0 0"><a class="cta" href="${escapeHtml(adviceUrl)}" style="display:inline-block;text-align:center;background:${BRAND.accent};color:#ffffff;font:700 14px ${SANS};padding:13px 18px;border-radius:10px;text-decoration:none">${escapeHtml(adviceCta)}</a></td></tr>${
              advice.zeroMin
                ? `
<tr><td style="padding:10px 0 0;font:11.5px ${MONO};letter-spacing:.1em;color:#C8D4EA">Temps passé de votre côté : 0 min</td></tr>`
                : ""
            }
</table></td></tr></table></td></tr>`
          : ""
      }`
    : ""
  // L187 : liens de l'actu = http(s) seulement (sinon pas de lien) ; lien du blog = chemin du site.
  const weeklyShown = firstPart ? weekly : null
  const blogShown = firstPart ? blogItem : null
  const newsUrl = weeklyShown ? httpUrl(weeklyShown.href) : null
  const toolUrl = weeklyShown ? httpUrl(weeklyShown.toolHref) : null
  const toolShown = Boolean(weeklyShown?.toolName && weeklyShown.toolText && toolUrl)
  const blogUrl = blogShown?.href && blogShown.href.startsWith("/") && !blogShown.href.startsWith("//") ? `${base}${blogShown.href}` : null
  const weeklyBlock = weeklyShown
    ? `${sectionTitle(weeklyNum, "L'ACTU DU DETAILING")}
<tr><td style="font:700 16.5px/1.3 ${SANS};color:${INK}">${escapeHtml(oneLine(weeklyShown.title))}</td></tr>
<tr><td style="padding:4px 0 6px;font:14.5px/1.5 ${SANS};color:${GREY}">${escapeHtml(oneLine(weeklyShown.body))}</td></tr>
<tr><td style="padding:0 0 ${newsUrl ? "4px" : "12px"};font:12.5px ${SANS};color:${SOFT}">Source : <span style="color:${INK};font-weight:600">${escapeHtml(oneLine(weeklyShown.sourceName ?? ""))}</span></td></tr>${
        newsUrl
          ? `
<tr><td style="padding:0 0 12px"><a href="${escapeHtml(newsUrl)}" style="font:700 12.5px ${SANS};color:${BLUE};text-decoration:none">Lire l'article →</a></td></tr>`
          : ""
      }${
        toolShown
          ? `
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};border-radius:14px"><tr><td style="padding:16px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 11px ${MONO};letter-spacing:.1em;color:#7FB0FF">NOUVEL OUTIL</td></tr>
<tr><td style="padding:8px 0 0;font:700 16px/1.3 ${SANS};color:#ffffff">${escapeHtml(oneLine(weeklyShown.toolName ?? ""))}</td></tr>
<tr><td style="padding:6px 0 0;font:14.5px/1.5 ${SANS};color:#C8D4EA">${escapeHtml(oneLine(weeklyShown.toolText ?? ""))}</td></tr>
<tr><td style="padding:10px 0 0"><a href="${escapeHtml(toolUrl ?? "")}" style="font:700 13px ${SANS};color:#7FB0FF;text-decoration:none">Voir l'outil →</a></td></tr>
</table></td></tr></table></td></tr>`
          : ""
      }`
    : ""
  const blogBlock = blogShown
    ? `${sectionTitle(blogNum, "SUR LE BLOG")}
<tr><td style="font:700 16.5px/1.3 ${SANS};color:${INK}">${escapeHtml(oneLine(blogShown.title))}</td></tr>${
        blogUrl
          ? `
<tr><td style="padding:6px 0 10px"><a href="${escapeHtml(blogUrl)}" style="font:700 13px ${SANS};color:${BLUE};text-decoration:none">Lire sur le blog →</a></td></tr>`
          : ""
      }`
    : ""
  const partnerBlock = partners.length
    ? `${sectionTitle(partnerNum, "CODE PARTENAIRE")}${partners
        .map(
          (o) => `
<tr><td style="font:700 15px/1.3 ${SANS};color:${INK}">${escapeHtml(oneLine(o.body))} · ${escapeHtml(oneLine(o.title))}</td></tr>
<tr><td style="padding:8px 0 16px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border:1.5px dashed ${BLUE};border-radius:6px;padding:7px 12px;font:700 14px ${MONO};letter-spacing:.06em;color:${INK};white-space:nowrap">${escapeHtml(oneLine(o.code ?? ""))}</td>
<td style="width:10px;font-size:0;line-height:0">&nbsp;</td>
<td style="background:${BLUE};border-radius:6px"><a href="${escapeHtml(o.href ?? "")}" style="display:inline-block;padding:8px 14px;font:700 13px ${SANS};color:#ffffff;text-decoration:none;white-space:nowrap">Voir l'offre</a></td>
</tr></table></td></tr>`,
        )
        .join("")}`
    : ""
  const newsTitle = newsNum ? `${sectionTitle(newsNum, "NOUVEAUTÉS")}\n` : ""
  const block = listRows
    .map(
      (r, i) => `<tr><td style="padding:16px 0;${i < listRows.length - 1 ? "border-bottom:1px solid #EEF1F5" : ""}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="42" valign="top" style="padding:2px 0 0"><span style="display:inline-block;width:30px;line-height:30px;text-align:center;background:#EAF1FF;color:${BLUE};font:700 14px ${MONO}">${r.num}</span></td>
<td valign="top"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 16.5px/1.3 ${SANS};color:${INK}">${escapeHtml(r.title)}</td><td align="right" valign="top" style="padding:2px 0 0 8px;white-space:nowrap">${tag(r)}</td></tr>
<tr><td colspan="2" style="padding:4px 0 0;font:14.5px/1.5 ${SANS};color:${GREY}">${escapeHtml(r.body)}</td></tr>
<tr><td colspan="2">${whereLine(r, r.ctaShort)}</td></tr>
</table></td></tr></table></td></tr>`,
    )
    .join("\n")
  const count = `${input.items.length} nouveauté${input.items.length > 1 ? "s" : ""}`
  const headline = !input.items.length ? "Le conseil de la semaine" : `${count}${part ? ` (${part.index}/${part.total})` : ""}, <span style="color:${BLUE}">0 € de plus</span>${account ? " sur votre abonnement." : "."}`
  const totRow = (label: string, value: string) =>
    `<tr><td style="padding:3px 0;font:12.5px ${MONO};color:${SOFT}">${label}</td><td align="right" style="padding:3px 0;font:12.5px ${MONO};color:${SOFT}">${value}</td></tr>`

  const nextRow = next
    ? `\n<tr><td style="padding:16px 0 0;font:14.5px/1.5 ${SANS};color:${INK}">${escapeHtml(nextLabel)} · <a href="${escapeHtml(`${base}${next.href}`)}" style="font-weight:700;color:${BLUE};text-decoration:none">Continuer →</a></td></tr>`
    : ""

  const html = keepColorsInDarkMode(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (max-width:480px){.cta{display:block!important}}</style><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${INK};color:${INK};font-family:${SANS}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK}"><tr><td align="center" style="padding:26px 12px 30px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px">
<tr><td align="center" style="font:800 26px ${SANS};letter-spacing:-.5px;color:#ffffff">${escapeHtml(BRAND.name)}<span style="color:${BRAND.accent}">.</span></td></tr>
<tr><td align="center" style="padding:8px 0 18px;font:13px ${MONO};letter-spacing:.12em;color:#9FB0CE">${input.items.length ? "VOS NOUVEAUTÉS DE LA SEMAINE" : "LE CONSEIL DE LA SEMAINE"}</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td style="padding:24px 22px 22px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:12px/1.8 ${MONO};letter-spacing:.06em;color:${SOFT}">RELEVÉ N° ${number} &nbsp;·&nbsp; ${escapeHtml(when)}<br>DE LA PART DE : ${escapeHtml(BRAND.name.toUpperCase())}<br>POUR : ${escapeHtml(forWho.toUpperCase())}</td></tr>
<tr><td style="padding:16px 0 8px;font:800 26px/1.15 ${SANS};letter-spacing:-.5px;color:${INK}">${headline}</td></tr>
${input.items.length ? `<tr><td style="font:15px/1.5 ${SANS};color:${GREY}">Ce qui a changé dans votre espace : ${escapeHtml(summary)}.</td></tr>` : ""}
${cut}
${adviceBlock}${weeklyBlock}${blogBlock}${partnerBlock}${newsTitle}${featuredBlock}
${block}
${cut}
${input.items.length ? `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${totRow("Nouvelles fonctions", String(newCount))}
${totRow("Améliorations", String(upCount))}
${totRow("Prix des nouveautés", "Inclus")}
<tr><td style="padding:10px 0 0;font:800 18px ${SANS};color:${INK}">Total</td><td align="right" style="padding:10px 0 0"><span style="background:${INK};color:#ffffff;padding:3px 10px;font:800 16px ${MONO}">0,00 €</span></td></tr>
</table></td></tr>
<tr><td style="padding:8px 0 0;font:12px/1.6 ${SANS};color:${SOFT}">${escapeHtml(pay)}</td></tr>` : ""}${nextRow}
<tr><td style="padding:18px 0 6px"><a href="${escapeHtml(openUrl)}" style="display:block;text-align:center;background:${INK};color:#ffffff;font:700 15px ${SANS};padding:14px;border-radius:10px;text-decoration:none">${escapeHtml(openButton)}</a></td></tr>
${adviceFlow ? `<tr><td align="center" style="padding:16px 0 0;font:12px/1.9 ${MONO};letter-spacing:.1em;color:${INK}">FLOW VOUS FAIT GAGNER TANT DE TEMPS</td></tr>\n` : ""}<tr><td align="center" style="padding:16px 0 0;font:12px/1.9 ${MONO};letter-spacing:.14em;color:${SOFT}">MERCI DE TRAVAILLER AVEC NOUS<br>À MARDI PROCHAIN</td></tr>
</table></td></tr></table></td></tr>
<tr><td align="center" style="padding:18px 0 0;font:11.5px/1.7 ${SANS};color:#9FB0CE">Une question ? Répondez à cet e-mail.<br>${escapeHtml(reason)}<br><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#C8D4EA">Me désinscrire en un clic</a><br>${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`)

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
    ...(weeklyShown
      ? [
          `${weeklyNum} L'ACTU DU DETAILING`,
          oneLine(weeklyShown.title),
          oneLine(weeklyShown.body),
          `Source : ${oneLine(weeklyShown.sourceName ?? "")}`,
          ...(newsUrl ? [`→ Lire l'article : ${newsUrl}`] : []),
          ...(toolShown ? ["", "NOUVEL OUTIL", oneLine(weeklyShown.toolName ?? ""), oneLine(weeklyShown.toolText ?? ""), `→ Voir l'outil : ${toolUrl}`] : []),
          "",
        ]
      : []),
    ...(blogShown
      ? [`${blogNum} SUR LE BLOG`, oneLine(blogShown.title), ...(blogUrl ? [`→ Lire sur le blog : ${blogUrl}`] : []), ""]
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
    ...(next ? [`${nextLabel} → ${base}${next.href}`, ""] : []),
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

/**
 * Mode sombre des messageries (Gmail iPhone et Android, Apple Mail) : la couleur posée sur une cellule
 * (`<td style="color:…">`) est assombrie alors que le fond du ticket reste sombre, et le texte devient illisible.
 * La couleur portée par un `<span>` est conservée : on recopie donc la couleur de chaque cellule de texte sur un
 * `<span>` qui entoure son contenu. Le fond reçoit aussi l'attribut `bgcolor`.
 */
export function keepColorsInDarkMode(html: string): string {
  const leafTd = /<td([^>]*?)style="([^"]*?)color:(#[0-9A-Fa-f]{3,6})([^"]*)"([^>]*)>((?:(?!<\/?td|<table)[\s\S])*?)<\/td>/g
  return html
    .replace(leafTd, (_m, a, b, color, c, d, inner) =>
      `<td${a}style="${b}color:${color}${c}"${d}><span style="color:${color}">${inner}</span></td>`,
    )
    .replace(/<table([^>]*?)style="([^"]*?)background:(#[0-9A-Fa-f]{3,6})/g, '<table$1bgcolor="$3" style="$2background:$3')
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
