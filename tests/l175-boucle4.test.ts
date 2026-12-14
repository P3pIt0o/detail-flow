import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { STEPS } from "@/lib/formation/content"
import { parseAnswer } from "@/lib/formation/progress"
import { planFeature, planLimit } from "@/lib/licensing/registry"

const step = (key: string) => STEPS.find((s) => s.key === key)!

describe("L175 — « Faire revenir tes clients » mène aux relances", () => {
  it("chemin exact vers les réglages de Flow, sans perdre les cartes cadeaux", () => {
    const daf = step("fideliser").daf!
    expect(daf.href).toBe("/admin/flow/reglages")
    expect(daf.text).toContain("Plus › Flow › Réglages")
    expect(daf.text).toContain("Plus › Cartes cadeaux")
  })
  it("les rappels de Flow sont annoncés selon PLAN_MATRIX", () => {
    if (!planFeature("FREE", "flow")) expect(step("fideliser").daf!.text).toContain("offre payante")
  })
})

describe("L175 — limites de l'offre gratuite annoncées", () => {
  it("devis par mois et abonnements actifs viennent de PLAN_MATRIX", () => {
    expect(step("clients-pros").daf!.text).toContain(`${planLimit("FREE", "maxQuotesPerMonth")} devis par mois`)
    expect(step("abonnement-entretien").daf!.text).toContain(`${planLimit("FREE", "maxActiveCustomerSubscriptions")} abonnements actifs`)
  })
})

describe("L175 — les listes saisies gardent leurs lignes", () => {
  it("matériel et objectifs : retours à la ligne conservés, espaces réduits", () => {
    for (const key of ["materiel", "objectifs"] as const) {
      expect(parseAnswer(key, "  aspirateur   \r\n injecteur\n\n\n\npolisseuse ")!.value).toBe("aspirateur\ninjecteur\n\npolisseuse")
    }
  })
  it("formules : le contenu garde ses lignes, le nom reste sur une seule", () => {
    const [f] = parseAnswer("formules", [{ nom: "Formule\nplus", contenu: "lavage\nintérieur", prixCents: 5000, dureeMin: 60 }])!.value as Array<{ nom: string; contenu: string }>
    expect(f).toMatchObject({ nom: "Formule plus", contenu: "lavage\nintérieur" })
  })
})

describe("L175 — inscription : politique de confidentialité", () => {
  it("le formulaire d'accès y renvoie", () => {
    expect(readFileSync("app/marketing/formation/connexion/page.tsx", "utf8")).toContain('href="/confidentialite"')
  })
})
