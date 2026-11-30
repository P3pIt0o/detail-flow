#!/usr/bin/env node
// L63 — Smoke test en LECTURE SEULE de pages publiques (GET uniquement ; aucun compte, aucun mot de passe).
// Usage : node scripts/smoke.mjs <url> [--demo-slug <slug>] [--expected-host <hôte>] [--strict]   (ou SMOKE_DEMO_SLUG)
// --expected-host : hôte canonique publié par le sitemap quand on teste une autre adresse (Preview).
// --strict (à utiliser dans le pipeline de fusion) : un contrôle « non configuré » fait échouer le smoke.
// Un seul domaine par appel : l'orchestrateur l'appelle une fois par domaine (site principal, sites clients).
// Contrôles : pages en 200 · sitemap limité au domaine testé · pas d'erreur JS bloquante si Playwright est présent.
// Le tenant de démo et le compte admin de démo ne sont PAS inventés : sans paramètre → « non configuré » (jamais « ok »).
import { pathToFileURL } from "node:url"

const PAGES = ["/", "/robots.txt"]

// `exemple.fr` et `www.exemple.fr` désignent le même site ; aucun autre sous-domaine n'est assimilé.
const bareHost = (host) => host.toLowerCase().replace(/^www\./, "")

async function get(fetchImpl, url) {
  const res = await fetchImpl(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15000) })
  // Une redirection hors du site (autre hôte, protocole ou port) ne prouve rien sur le domaine testé.
  if (res.url) {
    const from = new URL(url)
    const to = new URL(res.url)
    if (to.protocol !== from.protocol || bareHost(to.host) !== bareHost(from.host)) {
      return { status: 0, text: "", foreign: true }
    }
  }
  return { status: res.status, text: await res.text() }
}

async function checkBrowser(baseUrl, loadBrowser) {
  const unavailable = (detail) => ({ name: "Erreurs JS (navigateur)", status: "non configuré", detail: detail.slice(0, 160) })
  let chromium
  try {
    chromium = await loadBrowser()
  } catch {
    return unavailable("Playwright indisponible")
  }
  let browser
  try {
    browser = await chromium.launch()
  } catch (e) {
    return unavailable(`navigateur indisponible : ${e.message}`)
  }
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 120)))
    await page.goto(baseUrl, { waitUntil: "load", timeout: 30000 })
    return errors.length
      ? { name: "Erreurs JS (navigateur)", status: "ko", detail: errors.join(" | ") }
      : { name: "Erreurs JS (navigateur)", status: "ok" }
  } catch (e) {
    return { name: "Erreurs JS (navigateur)", status: "ko", detail: `page en échec : ${e.message}`.slice(0, 160) }
  } finally {
    await browser.close().catch(() => {})
  }
}

const loadChromium = async () => (await import("playwright")).chromium

/**
 * @param {{baseUrl: string, demoSlug?: string, expectedHost?: string, fetchImpl?: typeof fetch, browser?: boolean,
 *   loadBrowser?: () => Promise<any>, strict?: boolean}} o
 * @returns {Promise<{ok: boolean, incomplete: boolean, notConfigured: number, checks: {name: string, status: "ok"|"ko"|"non configuré", detail?: string}[]}>}
 */
export async function runSmoke({
  baseUrl,
  demoSlug,
  expectedHost,
  fetchImpl = fetch,
  browser = true,
  loadBrowser = loadChromium,
  strict = false,
}) {
  const base = new URL(baseUrl)
  const origin = base.origin
  const allowedHosts = new Set([base.host, expectedHost].filter(Boolean).map(bareHost))
  const checks = []
  const run = async (name, fn) => {
    try {
      checks.push({ name, ...(await fn()) })
    } catch (e) {
      checks.push({ name, status: "ko", detail: `erreur réseau : ${e.message}`.slice(0, 160) })
    }
  }

  for (const p of PAGES) {
    await run(`Page ${p}`, async () => {
      const r = await get(fetchImpl, origin + p)
      return r.status === 200 ? { status: "ok" } : { status: "ko", detail: `HTTP ${r.status}` }
    })
  }

  await run("Sitemap limité au domaine", async () => {
    const r = await get(fetchImpl, `${origin}/sitemap.xml`)
    if (r.status !== 200) return { status: "ko", detail: `HTTP ${r.status}` }
    const locs = [...r.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1])
    const foreign = locs.filter((l) => {
      try {
        return !allowedHosts.has(bareHost(new URL(l).host))
      } catch {
        return true
      }
    })
    if (!locs.length) return { status: "ko", detail: "sitemap vide" }
    return foreign.length
      ? { status: "ko", detail: `${foreign.length} adresse(s) hors domaine` }
      : { status: "ok", detail: `${locs.length} adresse(s)` }
  })

  const slug = demoSlug || undefined
  if (slug && /^[a-z0-9-]{1,60}$/i.test(slug)) {
    await run("Page du tenant de démo", async () => {
      const r = await get(fetchImpl, `${origin}/book/${slug}`)
      return r.status === 200 ? { status: "ok" } : { status: "ko", detail: `HTTP ${r.status}` }
    })
  } else if (slug) {
    checks.push({ name: "Page du tenant de démo", status: "ko", detail: "identifiant invalide" })
  } else {
    checks.push({ name: "Page du tenant de démo", status: "non configuré" })
  }
  // Compte admin de démo : aucun mot de passe dans le code ni en paramètre ; contrôle jamais déclaré « ok ».
  checks.push({ name: "Compte admin de démo", status: "non configuré", detail: "à brancher par le développeur" })

  if (browser) checks.push(await checkBrowser(origin, loadBrowser))

  const notConfigured = checks.filter((c) => c.status === "non configuré").length
  const noKo = checks.every((c) => c.status !== "ko")
  // Mode strict (pipeline de fusion) : un contrôle « non configuré » n'est pas une preuve → échec.
  return { ok: noKo && !(strict && notConfigured > 0), incomplete: notConfigured > 0, notConfigured, checks }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv[2]
  if (!url || !/^https?:\/\//.test(url)) {
    console.error("Usage : node scripts/smoke.mjs <url> [--demo-slug <slug>] [--expected-host <hôte>] [--strict]")
    process.exit(2)
  }
  const strict = process.argv.includes("--strict")
  const r = await runSmoke({
    baseUrl: url,
    demoSlug: arg("demo-slug") ?? process.env.SMOKE_DEMO_SLUG,
    expectedHost: arg("expected-host"),
    strict,
  })
  for (const c of r.checks) console.log(`${c.status.toUpperCase().padEnd(14)} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`)
  console.log(
    !r.ok
      ? `SMOKE : ÉCHEC${strict && r.incomplete ? ` (${r.notConfigured} contrôle(s) non configuré(s), mode strict)` : ""}`
      : r.incomplete
        ? `SMOKE : OK PARTIEL (${r.notConfigured} contrôle(s) non configuré(s))`
        : "SMOKE : OK",
  )
  process.exit(r.ok ? 0 : 1)
}
