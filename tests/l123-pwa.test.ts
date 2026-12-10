import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import manifest from "@/app/manifest"
import { installHintVariant, shouldOfferNotifications, shouldShowInstallHint } from "@/lib/push/client"

/** L123 — manifest, service worker, page hors connexion, visibilité de l'invitation. */

describe("manifest", () => {
  const m = manifest()

  it("start_url = « Aujourd'hui », plein écran, icônes 192/512 + maskable", () => {
    expect(m.start_url).toBe("/admin")
    expect(m.display).toBe("standalone")
    expect(m.name).toBe("DetailFlow")
    const icons = m.icons ?? []
    expect(icons.some((i) => i.sizes === "192x192")).toBe(true)
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true)
    expect(icons.some((i) => i.purpose === "maskable")).toBe(true)
  })

  it("raccourcis Aujourd'hui, Agenda et Nouveau client vers des écrans existants de l'admin", () => {
    const shortcuts = m.shortcuts ?? []
    expect(shortcuts.map((s) => [s.name, s.url])).toEqual([
      ["Aujourd'hui", "/admin"],
      ["Agenda", "/admin/calendrier"],
      ["Nouveau client", "/admin/clients/new"],
    ])
    for (const p of ["app/admin/(dashboard)/calendrier", "app/admin/(dashboard)/clients/new"]) {
      expect(() => readFileSync(`${p}/page.tsx`)).not.toThrow()
    }
  })
})

describe("service worker", () => {
  const sw = readFileSync("public/sw.js", "utf8")
  const code = sw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")

  it("aucune mise en cache de données : seule la page hors connexion", () => {
    expect(code).not.toMatch(/\.put\(/)
    expect(code).not.toMatch(/addAll\(/)
    expect(code.match(/cache\.add\(/g)).toHaveLength(1)
    expect(code).toContain('const OFFLINE_URL = "/hors-ligne.html"')
    expect(code).toMatch(/request\.mode !== "navigate"\) return/)
  })

  it("un toucher n'ouvre qu'une adresse de l'espace pro", () => {
    expect(code).toContain("function safeAdminUrl")
    expect(code).toMatch(/\^\\\/admin\(\\\/\|\$\)/)
  })

  it("page hors connexion autonome, sans script ni donnée", () => {
    const html = readFileSync("public/hors-ligne.html", "utf8")
    expect(html).toContain("Pas de réseau, vos données reviennent dès que la connexion revient")
    expect(html).not.toMatch(/<script|<img|<link/i)
  })

  it("enregistré avec la portée /admin (sites publics non touchés)", () => {
    const client = readFileSync("lib/push/client.ts", "utf8")
    expect(client).toContain('export const SW_SCOPE = "/admin"')
    expect(client).toContain("register(SW_URL, { scope: SW_SCOPE })")
  })
})

describe("invitation à installer", () => {
  it("invitation sur « Aujourd'hui », bouton dans « Plus », rien ailleurs", () => {
    expect(installHintVariant("/admin")).toBe("invite")
    expect(installHintVariant("/admin/plus")).toBe("button")
    expect(installHintVariant("/admin/calendrier")).toBeNull()
    expect(installHintVariant("/admin/parametres")).toBeNull()
    expect(installHintVariant(null)).toBeNull()
  })

  it("refermée : plus d'invitation, mais le bouton de « Plus » reste ; installée : rien", () => {
    expect(shouldShowInstallHint({ variant: "invite", standalone: false, dismissed: false })).toBe(true)
    expect(shouldShowInstallHint({ variant: "invite", standalone: false, dismissed: true })).toBe(false)
    expect(shouldShowInstallHint({ variant: "button", standalone: false, dismissed: true })).toBe(true)
    expect(shouldShowInstallHint({ variant: "button", standalone: true, dismissed: false })).toBe(false)
    expect(shouldShowInstallHint({ variant: null, standalone: false, dismissed: false })).toBe(false)
  })

  it("notifications proposées seulement dans l'appli installée, sur « Aujourd'hui », une fois", () => {
    const base = {
      onToday: true,
      standalone: true,
      supported: true,
      permission: "default",
      dismissed: false,
      hasKey: true,
      canSubscribe: true,
    }
    expect(shouldOfferNotifications(base)).toBe(true)
    expect(shouldOfferNotifications({ ...base, standalone: false })).toBe(false)
    expect(shouldOfferNotifications({ ...base, onToday: false })).toBe(false)
    expect(shouldOfferNotifications({ ...base, permission: "granted" })).toBe(false)
    expect(shouldOfferNotifications({ ...base, permission: "denied" })).toBe(false)
    expect(shouldOfferNotifications({ ...base, dismissed: true })).toBe(false)
    expect(shouldOfferNotifications({ ...base, hasKey: false })).toBe(false)
    expect(shouldOfferNotifications({ ...base, canSubscribe: false })).toBe(false)
  })

  it("la coque admin n'affiche plus l'aide sur toutes les pages", () => {
    const shell = readFileSync("components/admin/admin-shell.tsx", "utf8")
    expect(shell).toContain("<PwaInstallHint variant={installHintVariant(pathname)} />")
    expect(shell).not.toMatch(/<PwaInstallHint \/>/)
  })
})
