#!/usr/bin/env node
// L63 — Notification ntfy : titre + texte court + lien PR.
// `NTFY_TOPIC` est lu dans l'environnement (jamais écrit, jamais affiché). Sans lui : sortie propre, aucun envoi.
// Aucune mention de l'outil ou d'une IA dans les messages (on signe « L'équipe DetailFlow » si besoin).
import { pathToFileURL } from "node:url"

// « IA »/« AI » en majuscules seulement (« j'ai », « ia » dans un nom de branche restent permis).
const FORBIDDEN = /claude|anthropic/i
const FORBIDDEN_CASE = /\bIA\b|\bAI\b/
const NTFY_URL = "https://ntfy.sh"

/**
 * @param {{title?: string, message?: string, link?: string, env?: Record<string, string|undefined>, fetchImpl?: typeof fetch}} o
 * @returns {Promise<{sent: boolean, reason?: string}>} Ne lève jamais ; ne cite jamais le topic. */
export async function sendNotification({ title, message, link, env = process.env, fetchImpl = fetch }) {
  const topic = env.NTFY_TOPIC
  if (!topic) return { sent: false, reason: "NTFY_TOPIC absent : aucune notification envoyée" }
  const t = String(title ?? "").slice(0, 120)
  const m = String(message ?? "").slice(0, 500)
  const all = `${t} ${m} ${link ?? ""}`
  if (FORBIDDEN.test(all) || FORBIDDEN_CASE.test(all)) return { sent: false, reason: "texte refusé" }
  if (link && !/^https:\/\/\S+$/.test(link)) return { sent: false, reason: "lien invalide" }
  // Topic dans le corps JSON (pas dans l'URL) : il n'apparaît dans aucun journal d'adresse.
  const body = { topic, title: t, message: m, ...(link ? { click: link } : {}) }
  try {
    const res = await fetchImpl(NTFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
    return res.ok ? { sent: true } : { sent: false, reason: `ntfy a répondu ${res.status}` }
  } catch {
    return { sent: false, reason: "envoi impossible" }
  }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await sendNotification({ title: arg("title"), message: arg("message"), link: arg("link") })
  console.log(r.sent ? "Notification envoyée." : `Notification non envoyée : ${r.reason}`)
  // Code 3 : rien n'est parti (l'appelant ne doit pas croire que Clément est prévenu).
  process.exitCode = r.sent ? 0 : 3
}
