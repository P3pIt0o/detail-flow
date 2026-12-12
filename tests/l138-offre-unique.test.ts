import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import {
  ALL_IN_PLAN,
  COMMERCIAL_PLANS,
  LEGACY_COMMERCIAL_PLANS,
  PRICING_COPY,
  getCommercialPlans,
  getSelfServePlans,
} from "@/lib/pricing/plans"
import { ALL_IN_FEATURES, BUSINESS_FEATURES, PLAN_MATRIX, buildPlanMatrix, planFeature, planLimit } from "@/lib/licensing/registry"
import { isCreationAllowed } from "@/lib/licensing/resolver"
import { FEATURE_KEYS, type LicensePlan } from "@/lib/licensing/types"
import {
  SMS_MONTHLY_INCLUDED_BY_PLAN,
  monthlyIncludedSms,
  smsMonthlyIncludedByPlan,
} from "@/lib/sms/config"
import { COMMISSION_RULES } from "@/lib/billing/commercial-rules"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"
import { FlowSection } from "@/components/marketing/v4/flow-section"
import { Pricing } from "@/components/marketing/v4/pricing"
import { ConditionsContent } from "@/components/legal/conditions-content"
import { generateMetadata } from "@/app/marketing/layout"

/** Équivalent pur de canCreateWithinLimit (enforce.ts = getLimit + isCreationAllowed). */
const canAddMember = (plan: LicensePlan, currentMembers: number) =>
  isCreationAllowed(planLimit(plan, "maxTeamMembers"), currentMembers)

describe("L112 — réglage unique", () => {
  it("OFFRE_UNIQUE est activé", () => {
    expect(OFFRE_UNIQUE).toBe(true)
  })
})

describe("L112 — droits : l'offre unique et les anciens abonnés ont tout", () => {
  it.each(["PRO", "BUSINESS", "ENTERPRISE"] as const)("%s : exactement les droits de l'offre unique", (plan) => {
    for (const key of FEATURE_KEYS) {
      // L93 : team_members reste réservé à ENTERPRISE.
      const expected = key === "team_members" ? plan === "ENTERPRISE" : ALL_IN_FEATURES.includes(key)
      expect(planFeature(plan, key), `${plan}.${key}`).toBe(expected)
    }
    expect(planFeature(plan, "early_access")).toBe(false)
    expect(planFeature(plan, "e_invoicing")).toBe(true)
    expect(planFeature(plan, "leads_crm")).toBe(true)
    for (const key of ["maxCustomers", "maxVehicles", "maxQuotesPerMonth", "maxInvoicesPerMonth", "maxActiveCustomerSubscriptions"] as const) {
      expect(planLimit(plan, key), `${plan}.${key}`).toBeNull()
    }
    expect(planLimit(plan, "maxTeamMembers")).toBe(3)
  })

  it("ancien abonné 19,90 € (PRO) : même matrice que l'offre vendue", () => {
    // L93 : seule différence, team_members (ENTERPRISE uniquement).
    const sansEquipe = { ...PLAN_MATRIX.ENTERPRISE, features: { ...PLAN_MATRIX.ENTERPRISE.features, team_members: false } }
    expect(PLAN_MATRIX.PRO).toEqual(sansEquipe)
    expect(PLAN_MATRIX.BUSINESS).toEqual(sansEquipe)
  })

  it("gratuit : inchangé, sans facture électronique, équipe d'une personne", () => {
    expect(planFeature("FREE", "e_invoicing")).toBe(false)
    expect(PLAN_MATRIX.FREE.limits).toEqual({
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: 10,
      maxInvoicesPerMonth: 10,
      maxActiveCustomerSubscriptions: 2,
      maxTeamMembers: 1,
    })
    expect(planFeature("ESSENTIAL", "e_invoicing")).toBe(false)
  })

  it("FOUNDER : tout, équipe illimitée", () => {
    for (const key of FEATURE_KEYS) expect(planFeature("FOUNDER", key)).toBe(true)
    expect(planLimit("FOUNDER", "maxTeamMembers")).toBeNull()
  })

  it("équipe : 3ᵉ membre accepté, 4ᵉ refusé (propriétaire compris) ; gratuit : aucun membre en plus", () => {
    expect(canAddMember("ENTERPRISE", 1)).toBe(true)
    expect(canAddMember("ENTERPRISE", 2)).toBe(true)
    expect(canAddMember("ENTERPRISE", 3)).toBe(false)
    expect(canAddMember("PRO", 3)).toBe(false)
    expect(canAddMember("FREE", 1)).toBe(false)
    expect(canAddMember("FOUNDER", 50)).toBe(true)
  })

  it("commissions inchangées (0 % payant, Essentiel 2 % plafonné)", () => {
    expect(COMMISSION_RULES.ENTERPRISE.feeBps).toBe(0)
    expect(COMMISSION_RULES.PRO.feeBps).toBe(0)
    expect(COMMISSION_RULES.FREE).toEqual({ feeBps: 200, monthlyFeeCapCents: 1990 })
  })
})

describe("L112 — retour en arrière : OFFRE_UNIQUE à faux", () => {
  const legacy = buildPlanMatrix(false)

  it("anciens droits : PRO sans CRM ni reporting avancé ni facture électronique, BUSINESS = liste d'avant", () => {
    expect(legacy.PRO.features.leads_crm).toBe(false)
    expect(legacy.PRO.features.advanced_reporting).toBe(false)
    expect(legacy.PRO.features.e_invoicing).toBe(false)
    expect(legacy.PRO.limits.maxActiveCustomerSubscriptions).toBe(10)
    const businessOn = FEATURE_KEYS.filter((k) => legacy.BUSINESS.features[k])
    expect([...businessOn].sort()).toEqual([...BUSINESS_FEATURES].sort())
  })

  it("FREE et FOUNDER identiques dans les deux modes", () => {
    expect(legacy.FREE).toEqual(PLAN_MATRIX.FREE)
    expect(legacy.FOUNDER).toEqual(PLAN_MATRIX.FOUNDER)
  })

  it("ancienne grille et anciens SMS", () => {
    expect(getCommercialPlans(false).map((p) => p.id)).toEqual(["starter", "pro", "ultime", "entreprise"])
    expect(getCommercialPlans(false)).toBe(LEGACY_COMMERCIAL_PLANS)
    expect(smsMonthlyIncludedByPlan(false)).toEqual({ FREE: 0, PRO: 20 })
    expect(monthlyIncludedSms("PRO", "subscription", false)).toBe(20)
    expect(monthlyIncludedSms("ENTERPRISE", "subscription", false)).toBe(0)
  })
})

describe("L112 — SMS mensuels", () => {
  it("30 pour l'offre et les anciens abonnés payants, 0 en gratuit", () => {
    expect(SMS_MONTHLY_INCLUDED_BY_PLAN).toEqual({ FREE: 0, PRO: 30, BUSINESS: 30, ENTERPRISE: 30 })
    for (const plan of ["PRO", "BUSINESS", "ENTERPRISE"] as const) expect(monthlyIncludedSms(plan, "subscription")).toBe(30)
    expect(monthlyIncludedSms("FREE", "free")).toBe(0)
    expect(monthlyIncludedSms("ESSENTIAL", "free")).toBe(0)
    expect(monthlyIncludedSms(null)).toBe(0)
  })

  it("licence Lifetime (technique BUSINESS) : aucun SMS mensuel", () => {
    expect(monthlyIncludedSms("BUSINESS", "lifetime")).toBe(0)
  })

  it("plan inconnu ou clé d'objet : 0 (pas de lecture de prototype)", () => {
    expect(monthlyIncludedSms("FOUNDER", "free")).toBe(0)
    expect(monthlyIncludedSms("toString", "free")).toBe(0)
    expect(monthlyIncludedSms("__proto__", "free")).toBe(0)
  })

  it("l'attribution mensuelle lit le mode de facturation en base (Lifetime exclu)", () => {
    const credits = readFileSync(join(process.cwd(), "lib/sms/credits.ts"), "utf8")
    expect(credits).toMatch(/billingMode: companies\.billingMode/)
    expect(credits).toMatch(/monthlyIncludedSms\(company\?\.plan, company\?\.billingMode\)/)
  })
})

describe("L112 — offres affichées", () => {
  it("deux offres : Essentiel et DetailFlow, toutes deux en libre-service", () => {
    expect(COMMERCIAL_PLANS.map((p) => p.name)).toEqual(["Essentiel", "DetailFlow"])
    expect(getSelfServePlans().map((p) => p.id)).toEqual(["starter", "detailflow"])
  })

  it("Essentiel identique à l'ancienne grille", () => {
    expect(COMMERCIAL_PLANS[0]).toBe(LEGACY_COMMERCIAL_PLANS[0])
  })

  it("chaque fonction promise est accordée par le plan ; rien d'annoncé n'est promis", () => {
    for (const plan of COMMERCIAL_PLANS) {
      for (const key of plan.includedFeatures) expect(planFeature(plan.licensePlan!, key), `${plan.id}.${key}`).toBe(true)
    }
    expect(ALL_IN_PLAN.highlights.join(" ")).not.toMatch(/Cartes cadeaux|Tournée|Blog|Facture électronique|Équipe/)
  })

  it("SMS et commission des points forts lus dans les constantes", () => {
    expect(ALL_IN_PLAN.highlights).toContain("Rappels SMS : 30 offerts par mois")
    expect(ALL_IN_PLAN.highlights).toContain("Paiements en ligne : 0 % de commission DetailFlow")
  })

  it("en-tête de section", () => {
    expect(PRICING_COPY.title).toBe("Une seule offre, tout compris")
    expect(PRICING_COPY.trialHeadline).toBe("30 jours gratuits sur DetailFlow, sans carte bancaire.")
    expect(PRICING_COPY.note).toBe("Prix indiqués hors taxes.")
  })
})

/* ---------------- Aucun ancien nom d'offre ni ancien prix en public ---------------- */

const OLD_NAMES = /Indépendant|Performance|Fondateur|Ultime|19,90|34,90|59,90|\bÉquipe\b/g
/** Exceptions décidées au plan (D6, mention légale, libellé non commercial). */
const ALLOWED_PHRASES = [
  "plafonnée à 19,90 €/mois", // D6 : plafond de commission Essentiel, pas un prix d'offre
  "plafonnés à 19,90 €/mois",
  "Indépendant (personne physique)",
  "Équipe jusqu'à 3 personnes", // fonction annoncée, pas un nom d'offre
]
const strip = (text: string) => ALLOWED_PHRASES.reduce((t, p) => t.split(p).join(""), text)

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return walk(full)
    return /\.(ts|tsx)$/.test(name) ? [full] : []
  })
}

describe("L112 — aucun ancien nom d'offre ni ancien prix dans la vitrine et les pages publiques", () => {
  const root = process.cwd()

  it("sources de components/marketing/** (sites sur mesure exclus : components/custom-sites)", () => {
    const offenders: string[] = []
    for (const file of walk(join(root, "components/marketing"))) {
      const rel = relative(root, file)
      // Textes v2/v3 non affichés : hors périmètre (plan L112).
      if (/components\/marketing\/(v2|v3)\//.test(rel)) continue
      const found = strip(readFileSync(file, "utf8")).match(OLD_NAMES)
      if (found) offenders.push(`${rel}: ${[...new Set(found)].join(", ")}`)
    }
    expect(offenders).toEqual([])
  })

  it("rendu serveur : section tarifs, Flow, FAQ, conditions, titre et description Google", () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T12:00:00Z") })
    vi.stubEnv("STRIPE_PRICE_ALL_IN_YEARLY", "price_all_in_year")
    const marketingMetadata = generateMetadata()
    const texts = {
      pricing: renderToStaticMarkup(createElement(Pricing)).replace(/&#x27;/g, "'"),
      flow: renderToStaticMarkup(createElement(FlowSection)),
      faq: JSON.stringify(getLandingFaq(new Date())),
      conditions: renderToStaticMarkup(createElement(ConditionsContent)).replace(/&#x27;/g, "'"),
      seo: JSON.stringify(marketingMetadata),
    }
    for (const [name, text] of Object.entries(texts)) {
      expect(strip(text).match(OLD_NAMES), name).toBeNull()
    }
    expect(texts.pricing).toContain("39 €")
    expect(texts.conditions).toContain("DetailFlow</strong> — 39 € / mois ou 390 € / an")
    expect(String(marketingMetadata.title && (marketingMetadata.title as { absolute: string }).absolute)).toContain(
      "39 €/mois tout compris",
    )
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it("encart Lifetime et parcours en 4 étapes masqués de la page des tarifs", () => {
    const html = renderToStaticMarkup(createElement(Pricing))
    expect(html).not.toContain("Offre Lifetime")
    expect(html).not.toContain("DetailFlow grandit avec votre activité")
  })

  it("liste des offres aux conditions : deux offres", () => {
    const html = renderToStaticMarkup(createElement(ConditionsContent))
    expect(html).toContain("une formule gratuite et une formule payante")
    expect(html.match(/<li><strong>/g)).toHaveLength(2)
  })
})
