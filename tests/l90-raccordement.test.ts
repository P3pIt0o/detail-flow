/**
 * L90 — raccordement au `main` actuel : offre unique, comparateur et FAQ, plafond
 * affiché, ordre des passes du cron.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { campaignFeatureAllowed } from "@/lib/campaigns/access"
import { CAMPAIGNS_LOCKED_MESSAGE, CAMPAIGN_HOURLY_LIMIT, campaignHourlyLimit, estimatedSendLabel } from "@/lib/campaigns/core"
import { buildPlanMatrix } from "@/lib/licensing/registry"
import { ALL_IN_PLAN, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { COMPARE_CATEGORIES } from "@/components/marketing/v4/pricing-data"
import type { LicenseContext } from "@/lib/licensing/resolver"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const NOW = new Date("2026-12-05T10:00:00Z")
const ctx = (plan: LicenseContext["plan"]): LicenseContext => ({ plan, generation: plan ? "LIFETIME_V1" : null, overrides: [] })
const rows = COMPARE_CATEGORIES.flatMap((c) => c.rows)

describe("L90 — offre unique", () => {
  it("la carte DetailFlow annonce les campagnes (point fort et droit)", () => {
    expect(ALL_IN_PLAN.highlights).toContain("Campagnes et relances clients")
    expect(ALL_IN_PLAN.includedFeatures).toContain("client_campaigns")
  })

  it("comparateur : cochées pour l'offre payante seulement ; campagnes pub toujours « bientôt »", () => {
    const row = rows.find((r) => r.label === "Campagnes et relances clients")
    expect(row?.values).toEqual({ starter: false, detailflow: true })
    expect(row?.description).toBe("Créez des campagnes et des relances clients par e-mail ou SMS.")
    expect(rows.find((r) => r.label === "Campagnes pub et automatisations")?.values).toEqual({ starter: false, detailflow: "soon" })
  })

  it("PRO, BUSINESS, ENTERPRISE, FOUNDER acceptés ; FREE et compte sans offre refusés", () => {
    for (const p of ["PRO", "BUSINESS", "ENTERPRISE", "FOUNDER"] as const)
      expect(campaignFeatureAllowed(ctx(p), "client_campaigns", NOW), p).toBe(true)
    for (const p of ["FREE", null] as const) expect(campaignFeatureAllowed(ctx(p), "client_campaigns", NOW)).toBe(false)
  })

  it("le message de refus nomme l'offre vendue", () => {
    expect(CAMPAIGNS_LOCKED_MESSAGE).toBe("Les campagnes sont incluses dans l'offre DetailFlow.")
  })
})

describe("L90 — ancienne grille (retour en arrière)", () => {
  it("droits : PRO refusé, BUSINESS et ENTERPRISE acceptés", () => {
    const legacy = buildPlanMatrix(false)
    expect(legacy.PRO.features.client_campaigns).toBe(false)
    expect(legacy.BUSINESS.features.client_campaigns).toBe(true)
    expect(legacy.ENTERPRISE.features.client_campaigns).toBe(true)
  })

  it("comparateur et FAQ ne disent plus « bientôt » pour les campagnes", () => {
    const data = read("components/marketing/v4/pricing-data.ts")
    expect(data).toContain('row("Campagnes et relances clients", ultimeUp,')
    expect(read("components/marketing/v4/faq-data.ts")).not.toContain("Campagnes et relances clients")
    expect(LEGACY_COMMERCIAL_PLANS[2].highlights).toContain("Campagnes et relances clients")
  })
})

describe("L90 — plafond affiché", () => {
  it("e-mail : le plus petit des deux plafonds ; SMS : limite par entreprise", () => {
    expect(campaignHourlyLimit("email", {})).toBe(CAMPAIGN_HOURLY_LIMIT)
    expect(campaignHourlyLimit("email", { CAMPAIGNS_EMAIL_HOURLY_LIMIT: "40" })).toBe(40)
    expect(campaignHourlyLimit("email", { CAMPAIGNS_EMAIL_HOURLY_LIMIT: "500" })).toBe(CAMPAIGN_HOURLY_LIMIT)
    expect(campaignHourlyLimit("sms", { CAMPAIGNS_EMAIL_HOURLY_LIMIT: "40" })).toBe(CAMPAIGN_HOURLY_LIMIT)
    expect(estimatedSendLabel(90, "email", 40)).toBe("environ 3 heures")
  })

  it("l'assistant reçoit le plafond calculé par le serveur", () => {
    expect(read("app/admin/(dashboard)/clients/campagnes/nouvelle/page.tsx")).toContain('campaignHourlyLimit("email")')
    const wizard = read("components/admin/campaigns/campaign-wizard.tsx")
    expect(wizard).toContain("estimatedSendLabel(count, channel, hourlyLimit)")
    expect(wizard).not.toContain("{CAMPAIGN_HOURLY_LIMIT}")
  })
})

describe("L90 — cron", () => {
  it("les campagnes passent après les notifications et le point du jour", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src.indexOf("processDueNotifications(now)")).toBeLessThan(src.indexOf("runFlowDailyPass(now)"))
    expect(src.indexOf("runFlowDailyPass(now)")).toBeLessThan(src.indexOf("processDueCampaigns(now, routeStartMs)"))
  })
})
