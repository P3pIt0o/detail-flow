#!/usr/bin/env node
// L63 — Smoke test en LECTURE SEULE de pages publiques (GET uniquement ; aucun compte, aucun mot de passe).
// Usage : node scripts/smoke.mjs <url> [--demo-slug <slug>]   (ou SMOKE_DEMO_SLUG)
// Contrôles : pages en 200 · sitemap limité au domaine testé · pas d'erreur JS bloquante si Playwright est présent.
// Le tenant de démo et le compte admin de démo ne sont PAS inventés : sans paramètre → « non configuré » (jamais « ok »).
import { pathToFileURL } from "node:url"

const PAGES = ["/", "/robots.txt"]

async function get(fetchImpl, url) {
  const res = await fetchImpl(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15000) })
  return { status: res.status, text: await res.text() }
}

async function checkBrowser(baseUrl) {
  let chromium
  try {
    ;({ chromium } = await import("playwright"))
  } catch {
    return { name: "Erreurs JS (navigateur)", status: "non configuré", detail: "Playwright indisponible" }
  }
  let browser
  try {
    browser = await chromium.launch()
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 120)))
    await page.goto(baseUrl, { waitUntil: "load", timeout: 30000 })
    return errors.length
      ? { name: "Erreurs JS (navigateur)", status: "ko", detail: errors.join(" | ") }
      : { name: "Erreurs JS (navigateur)", status: "ok" }
  } catch (e) {
    return { name: "Erreurs JS (navigateur)", status: "non configuré", detail: `navigateur indisponible : ${e.message}`.slice(0, 160) }
  } finally {
    await browser?.close().catch(() => {})
  }
}

/**
 * @param {{baseUrl: string, demoSlug?: string, fetchImpl?: typeof fetch, browser?: boolean}} o
 * @returns {Promise<{ok: boolean, checks: {name: string, status: "ok"|"ko"|"non configuré", detail?: string}[]}>}
 */
export async function runSmoke({ baseUrl, demoSlug, fetchImpl = fetch, browser = true }) {
  const base = new URL(baseUrl)
  const origin = base.origin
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
        return new URL(l).host !== base.host
      } catch {
        return true
      }
    })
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

  if (browser) checks.push(await checkBrowser(origin))

  return { ok: checks.every((c) => c.status !== "ko"), checks }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv[2]
  if (!url || !/^https?:\/\//.test(url)) {
    console.error("Usage : node scripts/smoke.mjs <url> [--demo-slug <slug>]")
    process.exit(2)
  }
  const r = await runSmoke({ baseUrl: url, demoSlug: arg("demo-slug") ?? process.env.SMOKE_DEMO_SLUG })
  for (const c of r.checks) console.log(`${c.status.toUpperCase().padEnd(14)} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`)
  console.log(r.ok ? "SMOKE : OK" : "SMOKE : ÉCHEC")
  process.exit(r.ok ? 0 : 1)
}
