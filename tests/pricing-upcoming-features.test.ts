import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ALL_IN_PLAN, COMMERCIAL_PLANS, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { FEATURE_REGISTRY, PLAN_MATRIX, buildPlanMatrix } from "@/lib/licensing/registry"
import { COMMISSION_RULES } from "@/lib/billing/commercial-rules"
import { CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS } from "@/lib/customer-subscriptions/plan-policy"
import { LEGACY_SAAS_ADMIN_CHECKOUT_PLANS, SAAS_ADMIN_CHECKOUT_PLANS } from "@/lib/billing/saas-admin"
import { DESIRED_PLANS } from "@/lib/pricing/desired-plan"
import { COMPARE_CATEGORIES, getPlanUpcomingFeatures } from "@/components/marketing/v4/pricing-data"
import { LANDING_FAQ } from "@/components/marketing/v4/faq-data"

/**
 * L13 → L112. Les garanties de L13 restent : fonctions futures jamais cochées, aucune date, droits alignés.
 * L'ancienne grille (retour arrière) est vérifiée à l'identique via LEGACY_COMMERCIAL_PLANS ; le comparateur,
 * la FAQ et la page suivent l'offre unique.
 */

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const legacy = Object.fromEntries(LEGACY_COMMERCIAL_PLANS.map((p) => [p.id, p]))
const rows = COMPARE_CATEGORIES.flatMap((c) => c.rows)
const row = (label: string) => rows.find((r) => r.label === label)

const P6 = ["Automatisations avancées", "Marketing avancé", "Campagnes et relances clients", "Domaine personnalisé"]
const P11 =
  "Ces fonctionnalités sont en préparation. Elles ne sont pas incluses actuellement dans l'offre Performance. Leur disponibilité sera annoncée ultérieurement."

describe("L13 — A1 : fonctions futures séparées des droits", () => {
  it("upcomingFeatures ∩ includedFeatures = ∅ pour chaque offre, des deux grilles (par libellé du registre)", () => {
    for (const plan of [...COMMERCIAL_PLANS, ...LEGACY_COMMERCIAL_PLANS]) {
      const includedLabels = plan.includedFeatures.map((k) => FEATURE_REGISTRY[k].label)
      for (const label of plan.upcomingFeatures) expect(includedLabels, `${plan.id} : ${label}`).not.toContain(label)
    }
  })

  it("L112 : la facture électronique est annoncée, jamais promise (aucun module livré)", () => {
    expect(ALL_IN_PLAN.includedFeatures).not.toContain("e_invoicing")
    expect(ALL_IN_PLAN.upcomingFeatures).toContain("Facture électronique")
  })

  it("ancienne grille : Performance ne promet ni automations ni marketing", () => {
    expect(legacy.ultime.includedFeatures).not.toContain("automations")
    expect(legacy.ultime.includedFeatures).not.toContain("marketing")
  })

  it("ancienne matrice (retour arrière) : seules les deux clés L112 s'ajoutent à main @ 0fe7302", () => {
    const old = buildPlanMatrix(false)
    // On retire les deux clés ajoutées par L112 : le reste doit être octet pour octet celui d'avant.
    const stripped = Object.fromEntries(
      Object.entries(old).map(([plan, e]) => {
        const { e_invoicing: _e, ...features } = e.features
        const { maxTeamMembers: _t, ...limits } = e.limits
        return [plan, { features, limits }]
      }),
    )
    const hash = createHash("sha256").update(JSON.stringify(stripped)).digest("hex")
    expect(hash).toBe("87ddd660258a01af2e05849e89224acfb58d556556136b1773595d17e4972e17")
  })
})

describe("L13 — A4 : textes « arrive bientôt »", () => {
  it("ancienne grille : P11 mot pour mot sur Performance uniquement", () => {
    expect(legacy.ultime.upcomingNote).toBe(P11)
    for (const id of ["starter", "pro", "entreprise"]) expect(legacy[id].upcomingNote).toBeUndefined()
  })

  it("aucune date ni nom de mois (offre unique et comparateur)", () => {
    const texts = [
      ...COMMERCIAL_PLANS.flatMap((p) => [...p.upcomingFeatures, p.upcomingNote ?? ""]),
      ...(["starter", "detailflow"] as const).flatMap((id) =>
        getPlanUpcomingFeatures(id).flatMap((i) => [i.label, i.description ?? ""]),
      ),
    ]
    for (const t of texts) {
      expect(t).not.toMatch(/(?<!\p{L})(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|trimestre)(?!\p{L})/iu)
      // Le seul chiffre permis : « 3 personnes » (limite d'équipe décidée par la fiche L112).
      expect(t.replace("3 personnes", "")).not.toMatch(/\d/)
    }
  })
})

describe("L112 — libellés « arrive bientôt » identiques partout", () => {
  it("ancienne grille : cartes Performance et Équipe inchangées", () => {
    expect(legacy.ultime.upcomingFeatures).toEqual(P6)
    expect(legacy.entreprise.upcomingFeatures).toEqual([
      "Comptes et agendas par collaborateur",
      "Rendez-vous simultanés",
      "Campagnes et relances clients",
      "Domaine personnalisé",
    ])
  })

  it("comparateur : chaque fonction annoncée est « soon » pour DetailFlow, jamais pour Essentiel, jamais cochée", () => {
    const soon = getPlanUpcomingFeatures("detailflow").map((i) => i.label)
    expect(soon).toEqual([
      "Facture électronique",
      "Cartes cadeaux",
      "Campagnes pub et automatisations",
      "Blog et référencement",
      "Domaine personnalisé en autonomie",
      "Tournée",
      "Équipe jusqu'à 3 personnes",
    ])
    for (const label of soon) expect(row(label)?.values, label).toEqual({ starter: false, detailflow: "soon" })
    // Même liste que la carte (ordre libre).
    expect([...soon].sort()).toEqual([...ALL_IN_PLAN.upcomingFeatures].sort())
    expect(getPlanUpcomingFeatures("starter")).toEqual([])
  })

  it("FAQ : prix depuis la source, réponse domaine exacte", () => {
    expect(LANDING_FAQ.find((f) => f.q === "Combien coûte DetailFlow ?")?.a).toBe(
      "Essentiel est gratuit. L'offre DetailFlow coûte 39 €/mois tout compris, avec 30 jours gratuits.",
    )
    expect(LANDING_FAQ.find((f) => f.q === "Puis-je utiliser mon propre domaine ?")?.a).toBe(
      "Oui, un domaine peut déjà être relié sur demande, avec notre accompagnement. La gestion autonome du domaine personnalisé depuis votre espace arrive bientôt.",
    )
  })

  it("encart site sur mesure : domaine « sur demande », jamais présenté comme inclus sans réserve", () => {
    const pricing = read("components/marketing/v4/pricing.tsx")
    expect(pricing).toContain('"Domaine personnalisé (sur demande)"')
    expect(pricing).not.toContain('"Domaine personnalisé",')
  })
})

describe("L13 — A6 / N7 : analyse alignée sur les droits", () => {
  it("CA, rentabilité et analyse avancée : DetailFlow oui, Essentiel non", () => {
    const paid = { starter: false, detailflow: true }
    expect(row("Chiffre d'affaires & panier moyen")?.values).toEqual(paid)
    expect(row("Analyse avancée & répartition du CA")?.values).toEqual(paid)
    expect(row("Dépenses & analyse de rentabilité")?.values).toEqual(paid)
    for (const k of ["business_stats", "profitability_analysis", "advanced_reporting", "expense_management"] as const) {
      expect(PLAN_MATRIX.ENTERPRISE.features[k], k).toBe(true)
      expect(PLAN_MATRIX.FREE.features[k], k).toBe(false)
    }
  })
})

describe("L13 — N1 : points forts, valeurs issues des règles existantes", () => {
  it("ancienne grille : Performance, ordre et textes exacts", () => {
    expect(legacy.ultime.highlights).toEqual([
      "Tout Indépendant",
      "Abonnements clients illimités, 0 % de commission",
      "0 % de commission sur vos paiements en ligne",
      "Gestion des prospects (CRM)",
      "Statistiques avancées et répartition du chiffre d'affaires",
    ])
  })

  it("les chiffres affichés correspondent aux règles (0 % depuis L29, inchangé par L112)", () => {
    expect(COMMISSION_RULES.ENTERPRISE).toEqual({ feeBps: 0, monthlyFeeCapCents: 0 })
    expect(COMMISSION_RULES.BUSINESS).toEqual({ feeBps: 0, monthlyFeeCapCents: 0 })
    expect(COMMISSION_RULES.PRO).toEqual({ feeBps: 0, monthlyFeeCapCents: 0 })
    expect(CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS.ENTERPRISE).toBe(0)
    expect(PLAN_MATRIX.ENTERPRISE.limits.maxActiveCustomerSubscriptions).toBeNull()
  })

  it("aucune note « 50 SMS » (réservée à L15)", () => {
    expect(JSON.stringify(COMMERCIAL_PLANS) + JSON.stringify(COMPARE_CATEGORIES) + JSON.stringify(LANDING_FAQ)).not.toMatch(/50 SMS/)
  })
})

describe("L112 — listes d'achat", () => {
  it("offre unique achetable (ENTERPRISE) ; ancienne grille : PRO ; intention historique PRO conservée", () => {
    expect([...SAAS_ADMIN_CHECKOUT_PLANS]).toEqual(["ENTERPRISE"])
    expect([...LEGACY_SAAS_ADMIN_CHECKOUT_PLANS]).toEqual(["PRO"])
    expect([...DESIRED_PLANS]).toEqual(["PRO"])
    for (const id of ["ultime", "entreprise"]) {
      expect(legacy[id].availability).toBe("coming_soon")
      expect(legacy[id].cta.href).toBeNull()
    }
  })
})
