/**
 * L110 — textes de la notification et de l'e-mail du conseil du jour.
 * Fichier PUR. Signé « L'équipe DetailFlow », lien de désinscription en un clic.
 */
import type { CoachTip } from "./types"

export type CoachEmail = { subject: string; html: string; text: string }
export type CoachPush = { title: string; body: string; url: string; tag: string }

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`
}

/** Notification : titre et première ligne seulement (aucune donnée de client). */
export function buildCoachPush(tip: Pick<CoachTip, "title" | "lines">, day: string): CoachPush {
  return {
    title: truncate(`Conseil du jour : ${tip.title}`, 90),
    body: truncate(tip.lines[0] ?? "", 140),
    url: "/admin",
    tag: `coach-${day}`,
  }
}

export function buildCoachEmail(
  tip: Pick<CoachTip, "title" | "lines">,
  opts: { appUrl: string; unsubscribeUrl: string; actionLabel?: string },
): CoachEmail {
  const label = opts.actionLabel?.trim() || "Ouvrir DetailFlow"
  const p = (inner: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${inner}</p>`
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:520px;">
<p style="font-size:13px;color:#64748b;margin:0 0 8px;">Conseil du jour</p>
<h1 style="font-size:19px;line-height:1.3;margin:0 0 14px;">${escapeHtml(tip.title)}</h1>
${tip.lines.map((l) => p(escapeHtml(l))).join("\n")}
<p style="margin:20px 0;"><a href="${escapeHtml(opts.appUrl)}" style="display:inline-block;background:#1473f5;color:#fff;text-decoration:none;font-weight:600;border-radius:10px;padding:11px 18px;">${escapeHtml(label)}</a></p>
<p style="font-size:12px;color:#64748b;margin:24px 0 0;">L'équipe DetailFlow · <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir le conseil du jour</a></p>
</div>`
  const text = [
    "Conseil du jour",
    tip.title,
    ...tip.lines,
    `${label} : ${opts.appUrl}`,
    "L'équipe DetailFlow",
    `Ne plus recevoir le conseil du jour : ${opts.unsubscribeUrl}`,
  ].join("\n")
  return { subject: truncate(`Conseil du jour : ${tip.title}`, 100), html, text }
}

/** En-têtes de désinscription en un clic (RFC 8058). */
export function unsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  }
}
