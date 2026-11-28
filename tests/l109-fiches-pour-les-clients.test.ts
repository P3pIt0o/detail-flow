import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { NEWS } from "@/lib/newsletter/news"
import { sitemapEntriesForHost } from "@/lib/seo/host-sitemap"

const DIR = join(process.cwd(), "docs/lots")
const FORBIDDEN = /\b(IA|AI|Claude|Anthropic|GPT|agent|intelligence artificielle|cron|webhook|Drizzle|Neon|Vercel)\b/i

/** Fiches soumises à la règle : L109, L113 et tout lot à partir de L118. */
function requiredFiches(): { lot: string; file: string }[] {
  return readdirSync(DIR)
    .map((file) => ({ file, m: file.match(/^L(\d+)-.*\.md$/) }))
    .filter((x): x is { file: string; m: RegExpMatchArray } => !!x.m)
    .map(({ file, m }) => ({ lot: `L${m[1]}`, n: Number(m[1]), file }))
    .filter(({ n }) => n === 109 || n === 113 || n >= 118)
    .map(({ lot, file }) => ({ lot, file }))
}

function section(text: string): string | null {
  const start = text.search(/^## Pour les clients\s*$/m)
  if (start < 0) return null
  const rest = text.slice(start).split("\n").slice(1)
  const end = rest.findIndex((l) => l.startsWith("## "))
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim()
}

describe("L109 — fiches « Pour les clients » et liste des nouveautés", () => {
  it("L109 et L113 sont concernées", () => {
    const lots = requiredFiches().map((f) => f.lot)
    expect(lots).toContain("L109")
    expect(lots).toContain("L113")
  })

  it.each(requiredFiches())("$lot : section présente, 2 lignes max, sans jargon", ({ file }) => {
    const s = section(readFileSync(join(DIR, file), "utf8"))
    expect(s, `${file} : section « ## Pour les clients » manquante`).not.toBeNull()
    const lines = s!.split("\n").filter((l) => l.trim())
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.length).toBeLessThanOrEqual(2)
    expect(s).not.toMatch(FORBIDDEN)
  })

  it.each(requiredFiches())("$lot : cohérence avec lib/newsletter/news.ts", ({ lot, file }) => {
    const s = section(readFileSync(join(DIR, file), "utf8"))!
    const inNews = NEWS.some((n) => n.id === lot)
    if (s === "Rien à annoncer.") expect(inNews).toBe(false)
    else expect(inNews, `${lot} annonce une nouveauté absente de news.ts`).toBe(true)
  })

  it("liste des nouveautés : identifiants uniques, dates valides, textes courts sans jargon", () => {
    const ids = NEWS.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const n of NEWS) {
      expect(n.id).toMatch(/^L\d+$/)
      expect(n.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(n.title.length).toBeLessThanOrEqual(70)
      expect(n.body.length).toBeLessThanOrEqual(200)
      expect(`${n.title} ${n.body}`).not.toMatch(FORBIDDEN)
    }
  })

  it("/nouveautes jamais dans le sitemap d'un domaine client", () => {
    for (const host of ["www.spiritacs.com", "cleanyzer.fr"]) {
      expect(sitemapEntriesForHost(host).some((e) => e.url.includes("/nouveautes"))).toBe(false)
    }
  })

  it("lien « Nouveautés » au pied de la vitrine et dans l'en-tête du super-admin", () => {
    expect(readFileSync(join(process.cwd(), "components/marketing/v4/site-footer.tsx"), "utf8")).toContain('href: "/nouveautes"')
    expect(readFileSync(join(process.cwd(), "app/super-admin/layout.tsx"), "utf8")).toContain('href="/super-admin/nouveautes"')
  })
})
