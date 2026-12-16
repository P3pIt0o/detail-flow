import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { COMMERCIAL_PLANS, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { FEATURE_REGISTRY, PLAN_MATRIX, buildPlanMatrix } from "@/lib/licensing/registry"
import { COMMISSION_RULES } from "@/lib/billing/commercial-rules"
import { CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS } from "@/lib/customer-subscriptions/plan-policy"
import { getSaasAdminCheckoutPlans } from "@/lib/billing/saas-admin"
import { DESIRED_PLANS } from "@/lib/pricing/desired-plan"
import { COMPARE_CATEGORIES, getPlanUpcomingFeatures } from "@/components/marketing/v4/pricing-data"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"

/**
 * L13, adapté à L112/L138 : les cartes de l'ancienne grille restent figées (retour en arrière) ; le comparateur et
 * la FAQ décrivent l'offre unique.
 */
const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const byId = Object.fromEntries(LEGACY_COMMERCIAL_PLANS.map((p) => [p.id, p]))
const rows = COMPARE_CATEGORIES.flatMap((c) => c.rows)
const row = (label: string) => rows.find((r) => r.label === label)
const FAQ = getLandingFaq(new Date("2026-12-01T12:00:00Z"))
const ALL_PLANS = [...LEGACY_COMMERCIAL_PLANS, ...COMMERCIAL_PLANS]

// L90, L91 et L100 : « Campagnes et relances clients », « Automatisations avancées » et « Marketing avancé » (Campagnes pub) sont livrés.
const P6 = ["Domaine personnalisé"]
const P11 =
  "Ces fonctionnalités sont en préparation. Elles ne sont pas incluses actuellement dans l'offre Performance. Leur disponibilité sera annoncée ultérieurement."

describe("L13 — A1 : fonctions futures séparées des droits", () => {
  it("upcomingFeatures ∩ includedFeatures = ∅ pour chaque offre (par libellé du registre)", () => {
    for (const plan of ALL_PLANS) {
      const includedLabels = plan.includedFeatures.map((k) => FEATURE_REGISTRY[k].label)
      for (const label of plan.upcomingFeatures) expect(includedLabels, `${plan.id} : ${label}`).not.toContain(label)
    }
  })

  it("Performance inclut automations (L91) mais ne promet toujours pas marketing", () => {
    expect(byId.ultime.includedFeatures).toContain("automations")
    expect(byId.ultime.includedFeatures).not.toContain("marketing")
  })

  it("ancienne grille : droits Performance sans facture électronique ; offre unique : facture électronique", () => {
    expect(buildPlanMatrix(false).BUSINESS.features.e_invoicing).toBe(false)
    expect(PLAN_MATRIX.BUSINESS.features.e_invoicing).toBe(true)
  })

  it("PLAN_MATRIX figée (L138 : offre unique)", () => {
    const hash = createHash("sha256").update(JSON.stringify(PLAN_MATRIX)).digest("hex")
    // L112/L138 : PRO, BUSINESS et ENTERPRISE reçoivent tous les droits ; maxTeamMembers ajouté.
    // L90 + L100 : droits `client_campaigns` et `ad_campaigns` dans la matrice.
    // L93 : droit `team_members` dans la matrice (ENTERPRISE et FOUNDER seulement).
    // L121 : droit `pro_prospecting` (PRO, BUSINESS, ENTERPRISE, FOUNDER ; FREE et ESSENTIAL : non).
    expect(hash).toBe("13949beaf63a0dea6702a983b17afbcb855cc6cfabfedcb9fd9746d4dfca62e8")
  })
})

describe("L13 — A4 : textes « Prochainement »", () => {
  it("P11 mot pour mot sur Performance uniquement", () => {
    expect(byId.ultime.upcomingNote).toBe(P11)
    for (const id of ["starter", "pro", "entreprise"]) expect(byId[id].upcomingNote).toBeUndefined()
  })

  it("aucune date ni nom de mois", () => {
    const texts = [
      ...ALL_PLANS.flatMap((p) => [...p.upcomingFeatures, p.upcomingNote ?? ""]),
      ...(["starter", "detailflow"] as const).flatMap((id) =>
        getPlanUpcomingFeatures(id).flatMap((i) => [i.label, i.description ?? ""]),
      ),
    ]
    for (const t of texts) {
      expect(t).not.toMatch(/(?<!\p{L})(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|trimestre)(?!\p{L})/iu)
      expect(t.replace("Équipe jusqu'à 3 personnes", "")).not.toMatch(/\d/)
    }
  })
})

describe("L13 — A5 : annonces identiques partout", () => {
  it("anciennes cartes : Performance et Équipe", () => {
    expect(byId.ultime.upcomingFeatures).toEqual(P6)
    expect(byId.entreprise.upcomingFeatures).toEqual([
      "Comptes et agendas par collaborateur",
      "Rendez-vous simultanés",
      "Domaine personnalisé",
    ])
    expect(byId.starter.upcomingFeatures).toEqual([])
    expect(byId.pro.upcomingFeatures).toEqual([])
  })

  it("comparateur : non livré en « soon », jamais coché ; livré sur main coché", () => {
    for (const label of ["Facture électronique", "Cartes cadeaux", "Blog et référencement", "Équipe jusqu'à 3 personnes"]) {
      expect(row(label)?.values, label).toEqual({ starter: false, detailflow: "soon" })
    }
    expect(row("Domaine personnalisé")?.values).toEqual({ starter: false, detailflow: true })
    for (const label of ["Tournée", "Boutique partenaires", "Point du jour", "Flow, votre assistant"]) {
      expect(row(label)?.values, label).toEqual({ starter: true, detailflow: true })
    }
  })

  it("carte DetailFlow : mêmes annonces que le comparateur", () => {
    const plan = COMMERCIAL_PLANS.find((p) => p.id === "detailflow")!
    expect([...plan.upcomingFeatures].sort()).toEqual(getPlanUpcomingFeatures("detailflow").map((i) => i.label).sort())
  })

  it("FAQ : domaine personnalisé livré", () => {
    expect(FAQ.find((f) => f.q === "Puis-je utiliser mon propre domaine ?")?.a).toBe(
      "Oui, avec l'offre DetailFlow : vous reliez depuis votre espace un sous-domaine d'un nom que vous possédez déjà, par exemple reservation.monentreprise.fr.",
    )
  })

  it("admin : la liste « Prochainement » vient de la source commerciale", () => {
    const page = read("app/admin/(dashboard)/abonnement/page.tsx")
    expect(page).toMatch(/getCommercialPlanByLicensePlan/)
    expect(page).toMatch(/upcomingFeatures/)
    expect(page).toMatch(/Prochainement/)
    // Revue métier L13 : la mention P11 accompagne la liste admin, comme sur la landing.
    expect(page).toMatch(/upcomingNote/)
  })

  it("encart site sur mesure : domaine « sur demande », jamais présenté comme inclus sans réserve", () => {
    const pricing = read("components/marketing/v4/pricing.tsx")
    expect(pricing).toContain('"Domaine personnalisé (sur demande)"')
    expect(pricing).not.toContain('"Domaine personnalisé",')
  })
})

describe("L13 — A6 / N7 : analyse alignée sur les droits", () => {
  it("analyses et rentabilité réservées à l'offre payante, comme PLAN_MATRIX", () => {
    const paid = { starter: false, detailflow: true }
    expect(row("Chiffre d'affaires & panier moyen")?.values).toEqual(paid)
    expect(row("Analyse avancée & répartition du CA")?.values).toEqual(paid)
    expect(row("Dépenses & analyse de rentabilité")?.values).toEqual(paid)
    expect(PLAN_MATRIX.FREE.features.business_stats).toBe(false)
    expect(PLAN_MATRIX.PRO.features.profitability_analysis).toBe(true)
  })
})

describe("L13 — N1 : anciens points forts, valeurs issues des règles existantes", () => {
  it("Performance : ordre et textes exacts", () => {
    expect(byId.ultime.highlights).toEqual([
      "Tout Indépendant",
      // L29 (C1) : textes de commission à 0 %.
      "Abonnements clients illimités, 0 % de commission",
      "0 % de commission sur vos paiements en ligne",
      "Gestion des prospects (CRM)",
      "Statistiques avancées et répartition du chiffre d'affaires",
      // L100 — « Marketing avancé » livré sous ce nom.
      "Campagnes pub",
      // L90 : fonction livrée, adossée à `client_campaigns`.
      "Campagnes et relances clients",
    ])
    expect(byId.ultime.description).toBe(
      "Développez votre activité avec une gestion avancée de vos clients, de vos prospects et de votre rentabilité.",
    )
  })

  it("les chiffres affichés correspondent aux règles (0 % depuis L29)", () => {
    expect(COMMISSION_RULES.BUSINESS).toEqual({ feeBps: 0, monthlyFeeCapCents: 0 })
    expect(COMMISSION_RULES.PRO).toEqual({ feeBps: 0, monthlyFeeCapCents: 0 })
    expect(CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS.BUSINESS).toBe(0)
    expect(CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS.PRO).toBe(0)
    expect(PLAN_MATRIX.BUSINESS.limits.maxActiveCustomerSubscriptions).toBeNull()
  })

  it("Indépendant : point fort dépenses/rentabilité, adossé aux droits PRO", () => {
    expect(byId.pro.highlights[2]).toBe("Suivi des dépenses et analyse de rentabilité")
    expect(byId.pro.includedFeatures).toEqual(expect.arrayContaining(["expense_management", "profitability_analysis"]))
    // L13 : +1 point fort ; L29 : les 2 lignes de commission fusionnées en une ; L121 : + « Prospection pro ».
    expect(byId.pro.highlights).toHaveLength(9)
    expect(byId.pro.highlights[8]).toBe("Prospection pro")
    expect(byId.pro.includedFeatures).toContain("pro_prospecting")
  })

  it("aucune note « 50 SMS » (réservée à L15)", () => {
    expect(JSON.stringify(ALL_PLANS) + JSON.stringify(COMPARE_CATEGORIES) + JSON.stringify(FAQ)).not.toMatch(/50 SMS/)
  })
})

describe("L13 — A7 : anciennes offres Performance et Équipe non achetables", () => {
  it("coming_soon, aucun lien ; ancienne liste d'achat inchangée", () => {
    for (const id of ["ultime", "entreprise"]) {
      expect(byId[id].availability).toBe("coming_soon")
      expect(byId[id].cta.href).toBeNull()
    }
    expect([...getSaasAdminCheckoutPlans(false)]).toEqual(["PRO"])
    expect([...DESIRED_PLANS]).toEqual(["PRO"])
  })
})
