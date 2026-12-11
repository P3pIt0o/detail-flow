import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { SERVICES, OPTIONS } from "../scripts/cleanyzer-catalog-import.mjs"
import { sortVehicleTypesCitadineBerlineSuv } from "@/lib/booking/v2"

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8")

describe("L159 — prix SUV et ordre des véhicules", () => {
  it("Intérieur Excellence × SUV = 165 € ; autres prix inchangés", () => {
    const prices = Object.fromEntries(SERVICES.filter((s) => "prices" in s).map((s) => [s.slug, (s as { prices: number[] }).prices]))
    expect(prices["interieur-excellence"]).toEqual([115, 135, 165])
    expect(prices["interieur-eco"]).toEqual([50, 60, 75])
    expect(prices["interieur-premium"]).toEqual([80, 95, 120])
    expect(prices["exterieur-eco"]).toEqual([30, 40, 50])
    expect(prices["exterieur-excellence"]).toEqual([50, 65, 80])
  })

  it("le site affiche déjà 165 € (même valeur que la base)", () => {
    expect(read("components/custom-sites/cleanyzer/content.ts")).toContain("165")
  })

  it("options : Accident de soirée et Duo (vapeur + ozone), Duo après Ozone et Vapeur, prix inchangés", () => {
    const slugs = OPTIONS.map((o) => o.slug)
    expect(slugs.indexOf("duo-ozone-vapeur")).toBeGreaterThan(Math.max(slugs.indexOf("ozone"), slugs.indexOf("vapeur")))
    expect(OPTIONS.find((o) => o.slug === "vomi")).toMatchObject({ name: "Accident de soirée", price: 69 })
    expect(OPTIONS.find((o) => o.slug === "duo-ozone-vapeur")).toMatchObject({ name: "Duo (vapeur + ozone)", price: 75 })
  })

  it("ordre Citadine, Berline, SUV (tri de secours)", () => {
    const names = sortVehicleTypesCitadineBerlineSuv([{ name: "SUV" }, { name: "Citadine" }, { name: "Berline" }]).map((t) => t.name)
    expect(names).toEqual(["Citadine", "Berline", "SUV"])
  })

  it("migration : ciblée Cleanyzer, idempotente, sans DROP/RENAME", () => {
    const sql = read("scripts/cleanyzer-retours-tom-migration.sql")
    expect(sql).toContain("16500")
    expect(sql).toContain("c.slug = 'cleanyzer'")
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|\bDELETE\b|\bTRUNCATE\b/i)
    expect(sql).toContain("Accident de soirée")
    expect(sql).toContain("Duo (vapeur + ozone)")
  })
})
