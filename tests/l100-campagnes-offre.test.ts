import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { campaignAdvice } from "@/lib/ad-campaigns/model"
import { buildPlanMatrix } from "@/lib/licensing/registry"
import { ALL_IN_PLAN } from "@/lib/pricing/plans"
import { COMPARE_CATEGORIES } from "@/components/marketing/v4/pricing-data"

const row = (label: string) => COMPARE_CATEGORIES.flatMap((c) => c.rows).find((r) => r.label === label)

describe("L100 — droit ad_campaigns avec l'offre unique", () => {
  it("offre « DetailFlow » (et son essai), anciens PRO et BUSINESS l'ont ; FREE et ESSENTIAL non", () => {
    const m = buildPlanMatrix(true)
    for (const plan of ["ENTERPRISE", "PRO", "BUSINESS"] as const) expect(m[plan].features.ad_campaigns, plan).toBe(true)
    for (const plan of ["FREE", "ESSENTIAL"] as const) expect(m[plan].features.ad_campaigns, plan).toBe(false)
  })

  it("offre unique désactivée : BUSINESS l'a, PRO non", () => {
    const m = buildPlanMatrix(false)
    expect(m.BUSINESS.features.ad_campaigns).toBe(true)
    expect(m.PRO.features.ad_campaigns).toBe(false)
  })
})

describe("L100 — carte et comparateur « DetailFlow »", () => {
  it("carte : « Campagnes pub » inclus, plus rien « bientôt » sur les automatisations ni les campagnes", () => {
    expect(ALL_IN_PLAN.highlights).toContain("Campagnes pub")
    expect(ALL_IN_PLAN.includedFeatures).toContain("ad_campaigns")
    const soon = ALL_IN_PLAN.upcomingFeatures.join(" ")
    expect(soon).not.toContain("Automatisations")
    expect(soon).not.toContain("Campagnes pub")
    expect(soon).not.toContain("Marketing avancé")
  })

  it("comparateur : « Campagnes pub » cochée pour l'offre payante, pas de ligne fusionnée", () => {
    expect(row("Campagnes pub")?.values).toEqual({ starter: false, detailflow: true })
    expect(row("Campagnes pub et automatisations")).toBeUndefined()
  })
})

describe("L100 — mesure", () => {
  it("la page d'une campagne affiche les ouvertures du lien (semaine en cours et historique)", () => {
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/campagnes/[id]/page.tsx"), "utf8")
    expect(page).toContain("current.clicks")
    expect(page).toContain("w.clicks")
    expect(page).toContain("du lien")
  })

  it("coût égal à la marge : le texte ne dit pas « sous votre marge »", () => {
    const adv = campaignAdvice({ spendCents: 9000, clicks: 50, bookings: 2 }, null, 4500)
    expect(adv.kind).toBe("continue")
    expect(adv.text).toBe("Votre coût ne dépasse pas votre marge (45 €) : continuez encore une semaine.")
  })

  it("le programme pub est documenté, sans chiffre", () => {
    const doc = readFileSync(join(process.cwd(), "docs/programme-pub-L100.md"), "utf8")
    expect(doc.replace(/L100/g, "")).not.toMatch(/\d/)
  })
})
