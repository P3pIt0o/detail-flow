import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { GAP_CODE_ALPHABET, buildGapLink, codeFromBytes,gapPrices, parseGapParams, shouldApplyGapPromo } from "@/lib/flow/gaps/rules"

/** L152 — lien de réservation personnel. */
const valid = { serviceIds: [3, 4], vehicleTypeIds: [10, 11], today: "2026-12-07" }
const get = (q: string) => {
  const p = new URLSearchParams(q)
  return (k: string) => p.get(k)
}

describe("L152 — lien", () => {
  it("porte prestation, véhicule, jour et code", () => {
    const url = buildGapLink("https://detail.fr/reservation", { serviceId: 3, vehicleTypeId: 10, date: "2026-12-09", code: "BCDFGH2345" })
    const u = new URL(url)
    expect(u.pathname).toBe("/reservation")
    expect(Object.fromEntries(u.searchParams)).toEqual({ service: "3", vehicle: "10", date: "2026-12-09", promo: "BCDFGH2345" })
  })

  it("garde un paramètre existant (domaine de test) et se relit à l'identique", () => {
    const url = buildGapLink("https://x.fr/reservation?tenant=demo", { serviceId: 4, vehicleTypeId: 11, date: "2026-12-09", code: "BCDFGH2345" })
    expect(new URL(url).searchParams.get("tenant")).toBe("demo")
    const p = parseGapParams((k) => new URL(url).searchParams.get(k), valid)
    expect(p).toEqual({ serviceId: 4, vehicleTypeId: 11, date: "2026-12-09", promo: "BCDFGH2345" })
  })

  it("paramètres invalides ou d'un autre tenant : ignorés", () => {
    expect(parseGapParams(get("service=99&vehicle=abc&date=2026-02-30&promo=<script>"), valid)).toEqual({})
    expect(parseGapParams(get("date=2026-12-01"), valid)).toEqual({}) // jour passé
    expect(parseGapParams(get("promo=ab"), valid)).toEqual({})
  })

  it("le code est normalisé en majuscules", () => {
    expect(parseGapParams(get("promo=bcdfgh2345"), valid).promo).toBe("BCDFGH2345")
  })
})

describe("L152 — page de réservation (écran 2 de l'aperçu)", () => {
  it("prix barré : 89 € → 79 € ; jamais sous 0 ; rien sans réduction", () => {
    expect(gapPrices(8900, 1000)).toEqual({ beforeCents: 8900, afterCents: 7900 })
    expect(gapPrices(800, 1000)).toEqual({ beforeCents: 800, afterCents: 0 })
    expect(gapPrices(8900, 0)).toBeNull()
  })

  it("le tunnel affiche le prix barré et ne présélectionne aucun créneau (reporté par décision du 06/12)", () => {
    const src = readFileSync("components/booking-v2/booking-v2.tsx", "utf8")
    expect(src).not.toContain("gapPreselectSlot")
    expect(src).toContain("<s>{formatPriceCompact(offerPrices.beforeCents)}</s>")
  })
})

describe("L152 — la remise du lien survit à la saisie du véhicule", () => {
  const base = { auto: true, applied: false, vehicleTypeIds: [10] as (number | null)[], code: "BCDFGH2345" }

  it("à l'ouverture du lien (gabarit prérempli, marque et modèle vides) : le code est demandé", () => {
    expect(shouldApplyGapPromo(base)).toBe(true)
  })

  it("« Clio » lettre par lettre : le code est redemandé après chaque frappe", () => {
    // chaque frappe retire la remise (panier modifié) : tant que le client n'a pas retiré le code, elle revient
    for (const model of ["C", "Cl", "Cli", "Clio"]) expect(shouldApplyGapPromo(base), model).toBe(true)
  })

  it("rien si déjà appliqué, gabarit non choisi, ou code retiré / remplacé par le client", () => {
    expect(shouldApplyGapPromo({ ...base, applied: true })).toBe(false)
    expect(shouldApplyGapPromo({ ...base, vehicleTypeIds: [10, null] })).toBe(false)
    expect(shouldApplyGapPromo({ ...base, auto: false })).toBe(false)
    expect(shouldApplyGapPromo({ ...base, code: "" })).toBe(false)
  })

  it("le tunnel suit cette règle, ignore les réponses périmées et ne montre le bandeau que pour le code du lien", () => {
    const src = readFileSync("components/booking-v2/booking-v2.tsx", "utf8")
    expect(src).toContain("shouldApplyGapPromo({")
    expect(src).toContain("[serviceId, vehicles, promoInput, appliedPromo]")
    expect(src.match(/version !== cartVersion\.current/g)?.length).toBeGreaterThanOrEqual(1)
    expect(src).toContain("activePromo.code === gap.promo")
  })
})

describe("L152 — code personnel", () => {
  it("10 caractères, sans voyelle ni caractère ambigu", () => {
    const code = codeFromBytes(Uint8Array.from({ length: 16 }, (_, i) => i * 17))
    expect(code).toHaveLength(10)
    expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ2-9]{10}$/)
    expect(GAP_CODE_ALPHABET).not.toMatch(/[AEIOUY01]/)
  })
})
