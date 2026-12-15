// L187 — semaine ISO, validation de l'actu, publication programmée (logique pure).
import { describe, expect, it } from "vitest"
import { isPostLive, PLATFORM_BLOG_CTA } from "@/lib/blog/model"
import {
  currentWeekKey,
  isoWeekKey,
  nextWeekKey,
  safeExternalUrl,
  validateWeeklyNews,
  weeklyNewsToItem,
} from "@/lib/platform-content/weekly-news"
import { parseScheduledFor } from "@/lib/platform-content/api"

describe("L187 — semaine ISO", () => {
  it("jours de référence", () => {
    expect(isoWeekKey("2026-12-01")).toBe("2026-W49")
    expect(isoWeekKey("2026-12-07")).toBe("2026-W50")
    expect(isoWeekKey("2026-01-01")).toBe("2026-W01")
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53") // vendredi : encore la semaine 53 de 2026
    expect(isoWeekKey("2024-12-30")).toBe("2025-W01")
  })

  it("la semaine courante suit le jour de Paris (dimanche 23 h 30 UTC = lundi à Paris)", () => {
    expect(currentWeekKey(new Date("2026-12-06T22:30:00Z"))).toBe("2026-W49")
    expect(currentWeekKey(new Date("2026-12-06T23:30:00Z"))).toBe("2026-W50")
    expect(currentWeekKey(new Date("2026-12-06T10:00:00Z"))).toBe("2026-W49")
    expect(nextWeekKey(new Date("2026-12-01T09:00:00Z"))).toBe("2026-W50")
  })
})

const NOW = new Date("2026-12-01T09:00:00Z")
const OK = { week: "2026-W49", title: "Titre", summary: "Résumé.", sourceName: "Source", sourceUrl: "https://exemple.fr/a" }

describe("L187 — validation de l'actu", () => {
  it("accepte une actu valide, avec ou sans outil", () => {
    expect(validateWeeklyNews(OK, NOW)).toMatchObject({ ok: true, value: { tool: null } })
    const withTool = validateWeeklyNews({ ...OK, tool: { name: "Outil", text: "Une phrase.", url: "https://exemple.fr/o" } }, NOW)
    expect(withTool).toMatchObject({ ok: true, value: { tool: { name: "Outil" } } })
  })

  it.each([
    ["semaine mal formée", { week: "2026-49" }],
    ["semaine passée", { week: "2026-W48" }],
    ["titre vide", { title: "  " }],
    ["titre trop long", { title: "x".repeat(141) }],
    ["résumé vide", { summary: "" }],
    ["source vide", { sourceName: "" }],
    ["lien javascript", { sourceUrl: "javascript:alert(1)" }],
    ["lien sans protocole", { sourceUrl: "exemple.fr/a" }],
    ["outil incomplet", { tool: { name: "Outil", text: "", url: "https://exemple.fr/o" } }],
    ["outil avec lien data", { tool: { name: "Outil", text: "Phrase", url: "data:text/html,x" } }],
  ])("refuse : %s", (_label, patch) => {
    expect(validateWeeklyNews({ ...OK, ...patch }, NOW).ok).toBe(false)
  })

  it("les sauts de ligne sont aplatis (aucun en-tête ni ligne injectée)", () => {
    const r = validateWeeklyNews({ ...OK, title: "Ligne 1\r\nLigne 2" }, NOW)
    expect(r.ok && r.value.title).toBe("Ligne 1 Ligne 2")
  })

  it("liens externes : http(s) seulement", () => {
    expect(safeExternalUrl("https://a.fr/x")).toBe("https://a.fr/x")
    expect(safeExternalUrl("ftp://a.fr")).toBeNull()
    expect(safeExternalUrl("https://a.fr/ x")).toBeNull()
  })

  it("la ligne figée porte l'outil seulement s'il existe", () => {
    const base = { title: "T", summary: "S", sourceName: "N", sourceUrl: "https://a.fr" }
    expect(weeklyNewsToItem({ ...base, tool: null })).not.toHaveProperty("toolName")
    expect(weeklyNewsToItem({ ...base, tool: { name: "O", text: "P", url: "https://o.fr" } })).toMatchObject({ block: "news", toolName: "O" })
  })
})

describe("L187 — publication programmée", () => {
  const at = new Date("2026-12-04T06:00:00Z")
  it("brouillon : jamais en ligne ; publié : toujours", () => {
    expect(isPostLive({ status: "draft", scheduledFor: at }, new Date("2026-12-05T00:00:00Z"))).toBe(false)
    expect(isPostLive({ status: "published", scheduledFor: null }, at)).toBe(true)
  })
  it("programmé : avant l'heure non, à l'heure et après oui, sans heure non", () => {
    expect(isPostLive({ status: "scheduled", scheduledFor: at }, new Date(at.getTime() - 1))).toBe(false)
    expect(isPostLive({ status: "scheduled", scheduledFor: at }, at)).toBe(true)
    expect(isPostLive({ status: "scheduled", scheduledFor: at }, new Date(at.getTime() + 60_000))).toBe(true)
    expect(isPostLive({ status: "scheduled", scheduledFor: null }, at)).toBe(false)
  })
  it("date de l'API : fuseau obligatoire", () => {
    expect(parseScheduledFor("2026-12-08T07:00:00+01:00")?.toISOString()).toBe("2026-12-08T06:00:00.000Z")
    expect(parseScheduledFor("2026-12-08T06:00:00Z")).not.toBeNull()
    expect(parseScheduledFor("2026-12-08T07:00:00")).toBeNull()
    expect(parseScheduledFor("demain")).toBeNull()
    expect(parseScheduledFor(12345)).toBeNull()
  })
  it("bouton de fin d'article : « Essayer DetailFlow » vers l'inscription", () => {
    expect(PLATFORM_BLOG_CTA).toEqual({ label: "Essayer DetailFlow", href: "/demarrer" })
  })
})
