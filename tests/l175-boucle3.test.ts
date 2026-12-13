import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { autoSavePayload } from "@/lib/formation/calculators"

/** L175 — relecture @b6443b21 : un calculateur ne garde jamais tout seul un résultat mêlé aux exemples. */
const deplacement = ["km", "kmCost", "free", "minutes", "taux"]
const resultat = { zoneKm: 10, fraisCents: 1500 }

describe("L175 — enregistrement automatique des calculateurs", () => {
  it("un seul champ saisi : rien n'est gardé", () => {
    expect(autoSavePayload(resultat, deplacement, new Set(["km"]))).toBeNull()
  })
  it("déplacement rouvert : la zone rechargée ne suffit pas, le résultat gardé n'est pas écrasé", () => {
    expect(autoSavePayload(resultat, deplacement, new Set(["free", "km"]))).toBeNull()
  })
  it("tous les champs saisis ou rechargés : le résultat est gardé", () => {
    expect(autoSavePayload(resultat, deplacement, new Set(deplacement))).toEqual(resultat)
    expect(autoSavePayload(null, deplacement, new Set(deplacement))).toBeNull()
  })
  it("les trois calculateurs passent par ce filtre et préviennent quand des exemples restent", () => {
    const c = readFileSync("components/formation/calculators.tsx", "utf8")
    expect(c.match(/autoSavePayload\(payload, /g)).toHaveLength(3)
    expect(c.match(/useSaveOnLeave\("[a-z-]+", signedIn \? auto : null\)/g)).toHaveLength(3)
    expect(c.match(/remind=\{/g)).toHaveLength(3)
    expect(c).toContain('useFields(\n    {\n      km: "20"')
    expect(c).toContain('saved ? ["free"] : []')
  })
})
