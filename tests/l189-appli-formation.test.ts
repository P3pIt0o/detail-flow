import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { FORMATION_MANIFEST, TABS, searchEntries } from "@/lib/formation/shell-data"
import { GET } from "@/app/formation/manifest.webmanifest/route"
import { filterEntries } from "@/components/formation/search"
import { FORMATION_INSTALL_KEY, installMode } from "@/components/formation/install-app"
import { isFormationPath } from "@/components/marketing/v4/site-nav"
import { INSTALL_DISMISS_KEY, SW_SCOPE } from "@/lib/push/client"
import adminManifest from "@/app/manifest"

const read = (p: string) => readFileSync(p, "utf8")

describe("L189 — manifeste de l'appli Formation", () => {
  it("limité à /formation, installable, sombre", async () => {
    const m = await (GET().json() as Promise<typeof FORMATION_MANIFEST>)
    expect(m).toMatchObject({ id: "/formation", scope: "/formation", start_url: "/formation", display: "standalone", theme_color: "#070B16", background_color: "#070B16" })
    expect(m.icons.map((i) => i.sizes + i.purpose)).toEqual(expect.arrayContaining(["192x192any", "512x512any", "512x512maskable"]))
    expect(JSON.stringify(m)).not.toContain("/admin")
  })
  it("route physique (le middleware ignore les chemins avec un point) et déclarée par le layout", () => {
    expect(read("middleware.ts")).toContain("|.*\\\\.).*")
    expect(read("middleware.ts")).not.toContain("webmanifest")
    expect(read("app/marketing/formation/layout.tsx")).toContain('manifest: "/formation/manifest.webmanifest"')
  })
  it("start_url est DANS la portée (sinon Chromium élargit la portée à tout le site)", () => {
    expect(FORMATION_MANIFEST.start_url.startsWith(FORMATION_MANIFEST.scope)).toBe(true)
  })
  it("l'appli admin et son service worker sont inchangés", () => {
    const a = adminManifest()
    expect(a.start_url).toBe("/admin")
    expect(a.scope).toBe("/")
    expect(SW_SCOPE).toBe("/admin")
    expect(FORMATION_INSTALL_KEY).not.toBe(INSTALL_DISMISS_KEY)
  })
})

describe("L189 — vitrine masquée seulement sous /formation", () => {
  it.each(["/formation", "/formation/parcours", "/formation/etape/x", "/marketing/formation"])("%s", (p) => expect(isFormationPath(p)).toBe(true))
  it.each(["/", "/concours", "/formations", "/formation-detailing", "/admin", null])("%s", (p) => expect(isFormationPath(p)).toBe(false))
  it("nav et pied de page s'appuient dessus", () => {
    expect(read("components/marketing/v4/site-nav.tsx")).toContain("if (isFormationPath(pathname)) return null")
    expect(read("components/marketing/v4/site-footer.tsx")).toContain("isFormationPath(usePathname())")
  })
})

describe("L189 — cadre, recherche, installation", () => {
  it("quatre onglets", () => expect(TABS.map((t) => t.label)).toEqual(["Accueil", "Parcours", "Outils", "Conseils"]))
  it("barre latérale : sommaire, case par étape faite, étape en cours, « Bientôt », liens du haut, icônes", () => {
    const shell = read("components/formation/shell.tsx")
    for (const t of ["nextStep(done)", 'data-done={isDone', 'aria-current={s.key === current ? "step"', "Bientôt", "Mon dossier", "Mes 90 premiers jours", "detailflow.fr", "<TabIcon"]) expect(shell).toContain(t)
  })
  it("accueil : bouton « Continuer l'étape N » et cartes à bord coloré avec nombres calculés", () => {
    const home = read("app/marketing/formation/page.tsx")
    for (const t of ["Continuer l&apos;étape {num.n}", "fm-tile", "TOOLS.filter((t) => t.ready).length", "libraryItems().length", 'id="dossier"']) expect(home).toContain(t)
  })
  it("recherche : accents et casse ignorés, vide = rien", () => {
    const e = searchEntries()
    expect(e.length).toBeGreaterThan(0)
    expect(filterEntries(e, "")).toEqual([])
    expect(filterEntries(e, "   ")).toEqual([])
    const first = e[0].title
    expect(filterEntries(e, first.toUpperCase()).map((x) => x.href)).toContain(e[0].href)
    expect(filterEntries([{ kind: "Outil", title: "Céramique", href: "/x" }], "CERAMIQUE")).toHaveLength(1)
  })
  it("barre latérale : libellés de l'aperçu validé", () => {
    expect(TABS.filter((t) => "sideLabel" in t).map((t) => (t as { sideLabel: string }).sideLabel)).toEqual(["Tes outils", "Bibliothèque"])
  })
  it("installation : masquée si installée ou refusée ; iPhone en 3 étapes", () => {
    const base = { standalone: false, dismissed: false, ios: false, hasPrompt: false }
    expect(installMode({ ...base, standalone: true })).toBeNull()
    expect(installMode({ ...base, dismissed: true })).toBeNull()
    expect(installMode({ ...base, ios: true })).toBe("ios")
    expect(installMode({ ...base, hasPrompt: true })).toBe("native")
    expect(installMode(base)).toBeNull()
    expect(installMode({ ...base, chromium: true })).toBe("menu")
  })
  it("thème sombre unique à l'écran, impression claire", () => {
    const css = read("app/globals.css")
    expect(css).toMatch(/\.fm \{ --fm-bg: #070b16; --fm-card: #101830;[^}]*--fm-line: #1e2a47; --fm-blue: #5aa2ff/)
    expect(css).toMatch(/@media print \{\n\s*\.fm \{ --fm-bg: #f6f8fc/)
  })
})
