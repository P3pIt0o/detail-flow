import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  canManageSeo,
  defaultHomeTitle,
  parseGoogleBusinessUrl,
  parseGoogleSiteVerification,
  validateSeoSettings,
} from "@/lib/seo/settings"
import { buildMainNav, buildPlusGroups } from "@/lib/admin/nav"
import { NAV_ICONS } from "@/components/admin/nav-icons"
import { buildEmbedIframeSnippet, buildEmbedScriptSnippet } from "@/lib/embed/snippet"
import { getRozanLocalPage, rozanLocalSlugs } from "@/components/custom-sites/rozan/content"

const ROOT = join(__dirname, "..")
const read = (p: string) => readFileSync(join(ROOT, p), "utf8")

describe("L78 — code Google Search Console", () => {
  it("code seul ou balise complète", () => {
    expect(parseGoogleSiteVerification("")).toBe("")
    expect(parseGoogleSiteVerification(" abcDEF123_-xyz0 ")).toBe("abcDEF123_-xyz0")
    expect(parseGoogleSiteVerification('<meta name="google-site-verification" content="abcDEF123_-xyz0" />')).toBe("abcDEF123_-xyz0")
  })

  it("refuse toute injection ou autre balise", () => {
    for (const v of [
      '"><script>alert(1)</script>',
      '<meta name="description" content="abcDEF123_-xyz0">',
      "<script>abcdefghijkl</script>",
      "abc def ghi jkl",
      "court",
      `${"a".repeat(101)}`,
    ]) {
      expect(parseGoogleSiteVerification(v), v).toBeNull()
    }
  })
})

describe("L78 — lien de la fiche Google", () => {
  it("https et domaines Google seulement", () => {
    for (const ok of ["https://g.page/garage-martin", "https://maps.app.goo.gl/AbC123", "https://www.google.com/maps/place/Garage", "https://maps.google.com/?cid=123", "https://share.google/xyz"]) {
      expect(parseGoogleBusinessUrl(ok), ok).not.toBeNull()
    }
    for (const bad of [
      "http://g.page/garage",
      "https://evil.com/maps",
      "https://g.page.evil.com/x",
      "https://www.google.com/search?q=garage",
      "javascript:alert(1)",
      "https://user:pass@g.page/x",
      "https://goo.gl/abc",
      "g.page/garage",
    ]) {
      expect(parseGoogleBusinessUrl(bad), bad).toBeNull()
    }
    expect(parseGoogleBusinessUrl("")).toBe("")
  })

  it("validation complète et limites", () => {
    expect(validateSeoSettings({ homeTitle: "x".repeat(91) }).ok).toBe(false)
    expect(validateSeoSettings({ homeDescription: "x".repeat(301) }).ok).toBe(false)
    expect(validateSeoSettings({ googleBusinessUrl: "https://evil.com" }).ok).toBe(false)
    expect(validateSeoSettings({ homeTitle: "  Detailing   à Annecy ", googleSiteVerification: "abcDEF123_-xyz0" })).toEqual({
      ok: true,
      value: { homeTitle: "Detailing à Annecy", homeDescription: "", googleSiteVerification: "abcDEF123_-xyz0", googleBusinessUrl: "" },
    })
    expect(canManageSeo("EMPLOYEE")).toBe(false)
    expect(canManageSeo("ADMIN")).toBe(true)
  })

  it("titre par défaut « Detailing à {ville} — {entreprise} », nom seul sans ville", () => {
    expect(defaultHomeTitle("Garage Martin", "Annecy")).toBe("Detailing à Annecy — Garage Martin")
    expect(defaultHomeTitle("Garage Martin", " ")).toBe("Garage Martin")
    expect(defaultHomeTitle("Garage Martin", null)).toBe("Garage Martin")
  })

  it("titre/description saisis : sites standard seulement ; code Search Console : tous (D5)", () => {
    const layout = read("app/(site)/layout.tsx")
    expect(layout).toMatch(/isStandardSite = !seo\.customSiteKey && !seo\.isSpirit/)
    expect(layout).toMatch(/verification: \{ google: seoSettings\.googleSiteVerification \}/)
    expect(read("lib/seo/tenant-seo.server.ts")).toMatch(/seoSettings\.googleBusinessUrl/)
  })
})

describe("L78 — menu « Plus »", () => {
  const connaitre = (customSiteKey: string | null) =>
    buildPlusGroups({ intent: "public_page", customSiteKey }).find((g) => g.id === "connaitre")!.items.map((i) => i.href)

  it("Référencement et Blog sous « Mon site » ; menu principal inchangé", () => {
    // Flow (L125/L127) ouvre le groupe quand le droit est présent : il ne concerne pas L78.
    const items = connaitre(null).filter((h) => h !== "/admin/flow")
    expect(items.slice(0, 3)).toEqual(["/admin/page-publique", "/admin/referencement", "/admin/blog"])
    expect(buildMainNav().map((i) => i.href)).toEqual(["/admin", "/admin/calendrier", "/admin/clients", "/admin/plus"])
    expect(NAV_ICONS.seo).toBeDefined()
    expect(NAV_ICONS.blog).toBeDefined()
  })

  it("Cleanyzer et Rozan : pas de Blog ; Spirit ACS : Blog", () => {
    expect(connaitre("cleanyzer")).not.toContain("/admin/blog")
    expect(connaitre("rozan")).not.toContain("/admin/blog")
    expect(connaitre("spirit-acs")).toContain("/admin/blog")
    expect(connaitre("cleanyzer")).toContain("/admin/referencement")
  })

  it("enregistrement des réglages : tenant de la session, OWNER/ADMIN", () => {
    const actions = read("app/admin/(dashboard)/referencement/actions.ts")
    expect(actions).toMatch(/requireCompanyMember\(\)/)
    expect(actions).toMatch(/saveSeoSettings\(tenant\.id, v\.value\)/)
    expect(actions).toMatch(/canManageSeo\(role, isSuperAdmin\)/)
  })
})

describe("L78 — widget et pages locales", () => {
  it("widget : hauteur réservée et chargement différé", () => {
    expect(buildEmbedScriptSnippet("garage-martin")).toContain('style="min-height:900px"')
    const iframe = buildEmbedIframeSnippet("garage-martin")
    expect(iframe).toContain('loading="lazy"')
    expect(iframe).toContain("min-height:900px")
  })

  it("pages locales : titres, descriptions et H1 uniques", () => {
    const pages = rozanLocalSlugs().map((s) => getRozanLocalPage(s)!)
    expect(pages.length).toBeGreaterThan(0)
    for (const key of ["metaTitle", "metaDescription", "h1"] as const) {
      const values = pages.map((p) => p[key].trim())
      expect(values.every(Boolean), key).toBe(true)
      expect(new Set(values).size, key).toBe(values.length)
    }
  })
})

describe("L78 — aucune mention d'IA dans les textes ajoutés", () => {
  const files = [
    "components/admin/seo/seo-settings-form.tsx",
    "components/admin/seo/own-site-snippet.tsx",
    "components/admin/blog/blog-editor.tsx",
    "components/admin/blog/blog-locked.tsx",
    "components/admin/blog/blog-row-actions.tsx",
    "components/blog/blog-list.tsx",
    "app/(site)/blog/page.tsx",
    "app/(site)/blog/[slug]/page.tsx",
    "app/admin/(dashboard)/blog/page.tsx",
    "app/admin/(dashboard)/referencement/page.tsx",
    "lib/blog/model.ts",
    "lib/seo/settings.ts",
  ]
  it.each(files)("%s", (f) => {
    expect(read(f)).not.toMatch(/\bIA\b|intelligence artificielle|\bClaude\b|ChatGPT|\bGPT\b|\bagent\b/i)
  })
})
