/**
 * L119 — Gabarit COMMUN des e-mails envoyés aux CLIENTS FINAUX des detailers.
 *
 * Mise en page de la maquette validée, charte DetailFlow existante (bleu
 * #2563eb = équivalent clair de --primary, mêmes gris que lib/email/templates.ts).
 * Compatible clients mail : tableaux, styles en ligne, 600 px, lisible en mode
 * sombre (meta color-scheme + surcharges @media pour Apple Mail). Aucune image
 * obligatoire : sans logo, l'initiale du detailer est affichée.
 *
 * Fonctions PURES (aucun accès BDD) : toutes les données viennent de l'appelant,
 * qui les charge pour le tenant de l'e-mail. Toute valeur texte est échappée ici ;
 * seuls les champs suffixés `Html` sont injectés tels quels (déjà échappés).
 */

import { marketingOrigin } from "@/lib/tenant-shared"
import { PLATFORM_BRAND_NAME } from "@/lib/brand"

export const CLIENT_EMAIL_COLORS = {
  brand: "#2563eb",
  ink: "#0f172a",
  body: "#334155",
  muted: "#64748b",
  border: "#e2e8f0",
  bg: "#f1f5f9",
  okBg: "#dcfce7",
  okInk: "#166534",
  warnBg: "#fef3c7",
  warnInk: "#92400e",
} as const

const C = CLIENT_EMAIL_COLORS
const FONT = "Geist,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const REPLY_EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/

export function escClient(value: unknown): string {
  if (value === null || value === undefined) return ""
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** N'accepte qu'une URL absolue http(s) sans identifiants ; sinon null (pas de bouton). */
export function safeEmailUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.protocol !== "https:" && u.protocol !== "http:") return null
    if (u.username || u.password) return null
    return u.toString()
  } catch {
    return null
  }
}

/**
 * URL ABSOLUE du logo public d'un detailer (route existante /api/company-logo).
 * Null si le tenant n'a pas de logo ou si aucun domaine racine n'est configuré
 * (une URL relative ne s'affiche pas dans une boîte mail).
 */
export function companyLogoEmailUrl(
  slug: string | null | undefined,
  hasLogo: boolean,
  rootDomain: string | undefined = process.env.NEXT_PUBLIC_ROOT_DOMAIN,
): string | null {
  if (!hasLogo || !slug || !rootDomain?.trim()) return null
  return `${marketingOrigin(rootDomain)}/api/company-logo?company=${encodeURIComponent(slug)}`
}

export type ClientEmailIdentity = {
  businessName: string
  /** Adresse réellement utilisée en replyTo (affiche « Répondez à cet e-mail »). */
  replyEmail?: string | null
  businessPhone?: string | null
  /** URL absolue du logo (companyLogoEmailUrl), sinon initiale. */
  logoUrl?: string | null
  /** Mentions légales courtes sous la carte (ex. adresse, SIRET de la facture). */
  legalLine?: string | null
}

export type PillTone = "ok" | "warn"
export type EmailPill = { text: string; tone: PillTone }

export type EmailButton = { label: string; url: string | null | undefined }

/** Bloc « véhicule » : titre (marque modèle ou gabarit) + lignes secondaires. */
export function vehicleBox(title: string, lines: string[]): string {
  const sub = lines
    .filter((l) => l && l.trim())
    .map((l) => escClient(l))
    .join("<br>")
  return `<tr><td class="df-pad" style="padding:18px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
<tr><td class="df-soft" style="background:${C.bg};border-radius:14px;padding:14px 16px;font-family:${FONT};font-size:13px;line-height:1.6;color:${C.muted};">
<div class="df-ink" style="font-size:15px;font-weight:700;color:${C.ink};">${escClient(title)}</div>${sub}
</td></tr></table></td></tr>`
}

export function pillHtml(p: EmailPill): string {
  const bg = p.tone === "ok" ? C.okBg : C.warnBg
  const ink = p.tone === "ok" ? C.okInk : C.warnInk
  return `<span style="display:inline-block;background:${bg};color:${ink};font-size:12px;font-weight:700;border-radius:999px;padding:5px 11px;white-space:nowrap;">${escClient(p.text)}</span>`
}

/** Bloc montant : libellé + pastille, grand montant (déjà formaté), lignes de détail. */
export function amountBox(o: {
  label: string
  amount: string
  suffix?: string | null
  pill?: EmailPill | null
  rows?: [label: string, value: string][]
}): string {
  const rows = (o.rows ?? [])
    .map(
      ([l, v]) =>
        `<tr><td style="padding:4px 0;font-family:${FONT};font-size:14px;color:${C.body};" class="df-body">${escClient(l)}</td><td align="right" style="padding:4px 0;font-family:${FONT};font-size:14px;font-weight:700;color:${C.ink};white-space:nowrap;" class="df-ink">${escClient(v)}</td></tr>`,
    )
    .join("")
  return `<tr><td class="df-pad" style="padding:18px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border:1px solid ${C.border};border-radius:16px;">
<tr><td style="padding:16px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:2px 0;font-family:${FONT};font-size:14px;color:${C.body};" class="df-body">${escClient(o.label)}</td><td align="right" style="padding:2px 0;">${o.pill ? pillHtml(o.pill) : ""}</td></tr>
<tr><td style="padding:6px 0 4px;font-family:${FONT};font-size:28px;line-height:1.2;font-weight:800;color:${C.ink};white-space:nowrap;" class="df-ink">${escClient(o.amount)}</td><td align="right" style="padding:6px 0 4px;font-family:${FONT};font-size:14px;color:${C.body};" class="df-body">${escClient(o.suffix ?? "")}</td></tr>
${rows}
</table></td></tr></table></td></tr>`
}

/** Bloc libre (contenu déjà échappé) dans la marge de la carte. */
export function htmlBlock(innerHtml: string): string {
  return `<tr><td class="df-pad df-body" style="padding:16px 28px 0;font-family:${FONT};font-size:14px;line-height:1.6;color:${C.body};">${innerHtml}</td></tr>`
}

/** Tableau libellé / valeur sobre (récapitulatifs d'abonnement, références…). */
export function detailRows(rows: [label: string, value: string][]): string {
  if (!rows.length) return ""
  const tr = rows
    .map(
      ([l, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-family:${FONT};font-size:14px;color:${C.muted};vertical-align:top;">${escClient(l)}</td><td align="right" class="df-ink" style="padding:6px 0;font-family:${FONT};font-size:14px;font-weight:600;color:${C.ink};">${escClient(v)}</td></tr>`,
    )
    .join("")
  return `<tr><td class="df-pad" style="padding:18px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="df-soft" style="border-collapse:separate;background:${C.bg};border-radius:14px;">
<tr><td style="padding:10px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${tr}</table></td></tr></table></td></tr>`
}

function buttonHtml(b: { label: string; url: string }, primary: boolean): string {
  const style = primary
    ? `background:${C.brand};color:#ffffff;border:1.5px solid ${C.brand};`
    : `background:#ffffff;color:${C.brand};border:1.5px solid ${C.brand};`
  return `<a href="${escClient(b.url)}" class="${primary ? "df-btn" : "df-btn2"}" style="display:block;${style}text-align:center;text-decoration:none;font-family:${FONT};font-weight:700;font-size:15px;line-height:1.3;border-radius:12px;padding:14px 16px;">${escClient(b.label)}</a>`
}

export type ClientEmailOptions = {
  identity: ClientEmailIdentity
  /** Texte d'aperçu (boîte de réception), optionnel. */
  preheader?: string | null
  /** Prénom / nom du client : « Bonjour X, ». */
  customerName?: string | null
  title: string
  /** Paragraphes d'introduction (déjà échappés, <strong> autorisé). */
  introHtml?: string[]
  /** Blocs intermédiaires (vehicleBox, amountBox, detailRows, htmlBlock…). */
  blocks?: string[]
  primary?: EmailButton | null
  secondary?: EmailButton | null
  /** Paragraphes après les boutons (déjà échappés). */
  afterHtml?: string[]
}

/** Gabarit commun : renvoie le document HTML complet. */
export function clientEmailLayout(o: ClientEmailOptions): string {
  const id = o.identity
  const name = id.businessName?.trim() || "Votre professionnel"
  const initial = escClient((name.match(/[\p{L}\p{N}]/u)?.[0] ?? "•").toUpperCase())
  const logoUrl = safeEmailUrl(id.logoUrl)
  const avatar = logoUrl
    ? `<img src="${escClient(logoUrl)}" width="48" height="48" alt="${escClient(name)}" style="display:block;width:48px;height:48px;border-radius:50%;object-fit:cover;border:0;">`
    : `<div style="width:48px;height:48px;border-radius:50%;background:${C.brand};color:#ffffff;font-family:${FONT};font-weight:800;font-size:21px;line-height:48px;text-align:center;">${initial}</div>`

  const p = (html: string) =>
    `<p class="df-body" style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:1.55;color:${C.body};">${html}</p>`

  const primaryUrl = safeEmailUrl(o.primary?.url)
  const secondaryUrl = safeEmailUrl(o.secondary?.url)
  const buttons: string[] = []
  if (o.primary && primaryUrl) buttons.push(buttonHtml({ label: o.primary.label, url: primaryUrl }, true))
  // Sans bouton principal, le bouton secondaire prend le style principal (maquette facture).
  if (o.secondary && secondaryUrl) buttons.push(buttonHtml({ label: o.secondary.label, url: secondaryUrl }, buttons.length === 0))
  const buttonsHtml = buttons.length
    ? `<tr><td class="df-pad" style="padding:22px 28px 0;">${buttons.join(`<div style="height:10px;line-height:10px;font-size:0;">&nbsp;</div>`)}</td></tr>`
    : ""

  const after = (o.afterHtml ?? []).filter(Boolean)
  const afterHtml = after.length ? `<tr><td class="df-pad" style="padding:8px 28px 0;">${after.map(p).join("")}</td></tr>` : ""

  // « Répondez à cet e-mail » seulement pour une adresse plausible (même règle que les abonnements).
  const replyRaw = id.replyEmail?.trim()
  const reply = replyRaw && replyRaw.length <= 254 && REPLY_EMAIL_RE.test(replyRaw) ? replyRaw : null
  const phone = id.businessPhone?.trim()
  const contactLeft = reply ? `Une question ? <strong class="df-ink" style="color:${C.ink};">Répondez à cet e-mail</strong>` : ""
  const contactRight = phone
    ? `<a href="tel:${escClient(phone.replace(/[^\d+]/g, ""))}" class="df-ink" style="color:${C.ink};font-weight:700;text-decoration:none;">${escClient(phone)}</a>`
    : ""
  const contactHtml =
    contactLeft || contactRight
      ? `<tr><td style="padding:22px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.border};" class="df-line"><tr>
<td class="df-pad df-body" style="padding:16px 28px;font-family:${FONT};font-size:13px;color:${C.body};">${contactLeft}</td>
<td align="right" class="df-pad" style="padding:16px 28px;font-family:${FONT};font-size:13px;white-space:nowrap;">${contactRight}</td>
</tr></table></td></tr>`
      : `<tr><td style="height:26px;line-height:26px;font-size:0;">&nbsp;</td></tr>`

  const legal = [name, id.legalLine?.trim()].filter(Boolean).map(escClient).join(" · ")
  const preheader = o.preheader?.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escClient(o.preheader.trim())}</div>`
    : ""

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${escClient(o.title)}</title>
<style>
@media (prefers-color-scheme: dark) {
  .df-bg { background:#0b1120 !important; }
  .df-card { background:#111827 !important; border-color:#1f2937 !important; }
  .df-soft { background:#1f2937 !important; }
  .df-ink { color:#f8fafc !important; }
  .df-body { color:#cbd5e1 !important; }
  .df-line { border-color:#1f2937 !important; }
  .df-btn2 { background:#111827 !important; color:#93c5fd !important; border-color:#93c5fd !important; }
}
@media (max-width:480px) { .df-pad { padding-left:18px !important; padding-right:18px !important; } }
</style></head>
<body class="df-bg" style="margin:0;padding:0;background:${C.bg};">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="df-bg" style="background:${C.bg};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td class="df-card" style="background:#ffffff;border:1px solid ${C.border};border-radius:20px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td class="df-pad" style="padding:22px 28px;border-bottom:1px solid ${C.border};">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px;vertical-align:middle;">${avatar}</td>
<td class="df-ink" style="vertical-align:middle;font-family:${FONT};font-size:18px;font-weight:800;color:${C.ink};">${escClient(name)}</td>
</tr></table></td></tr>
<tr><td class="df-pad" style="padding:22px 28px 0;">
${o.customerName?.trim() ? `<p style="margin:0 0 6px;font-family:${FONT};font-size:14px;color:${C.muted};">Bonjour ${escClient(o.customerName.trim())},</p>` : ""}
<h1 class="df-ink" style="margin:0;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:800;color:${C.ink};">${escClient(o.title)}</h1>
${(o.introHtml ?? []).filter(Boolean).map(p).join("")}
</td></tr>
${(o.blocks ?? []).filter(Boolean).join("\n")}
${buttonsHtml}
${afterHtml}
${contactHtml}
</table></td></tr>
<tr><td align="center" style="padding:14px 8px 0;font-family:${FONT};font-size:11px;line-height:1.6;color:${C.muted};">
${legal}<br>Envoyé avec ${PLATFORM_BRAND_NAME}
</td></tr>
</table></td></tr></table>
</body></html>`
}

/* --------------------------- Règles d'affichage --------------------------- */

/**
 * Pastille d'une FACTURE d'après les montants existants (aucun calcul nouveau) :
 *  reste <= 0 → « ✓ Réglée » ; 0 < reste < total → « Acompte payé » ;
 *  reste >= total → « À régler avant le <échéance> » ou « À régler ».
 */
export function invoicePill(totalCents: number, balanceCents: number, dueDateLabel?: string | null): EmailPill {
  if (balanceCents <= 0) return { text: "✓ Réglée", tone: "ok" }
  if (balanceCents < totalCents) return { text: "Acompte payé", tone: "warn" }
  return { text: dueDateLabel ? `À régler avant le ${dueDateLabel}` : "À régler", tone: "warn" }
}

/** Libellé véhicule : « Marque Modèle » s'il existe, sinon null. */
export function vehicleModelLabel(brand?: string | null, model?: string | null): string | null {
  const label = [brand, model].map((v) => (v ?? "").trim()).filter(Boolean).join(" ")
  return label || null
}

/** Nom court pour les phrases (« votre Golf ») : modèle, sinon marque, sinon « véhicule ». */
export function vehicleShortName(brand?: string | null, model?: string | null): string {
  return (model ?? "").trim() || (brand ?? "").trim() || "véhicule"
}
