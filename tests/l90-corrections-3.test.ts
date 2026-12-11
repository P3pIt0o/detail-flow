import { describe, expect, it } from "vitest"
import {
  CAMPAIGN_PASS_BUDGET_MS,
  CAMPAIGN_ROUTE_BUDGET_MS,
  campaignPassDeadline,
} from "@/lib/campaigns/core"

/** L90 — revue @2bd8590 : budget de la passe compté aussi depuis le début de la route cron. */
describe("L90 — échéance de la passe campagnes", () => {
  const start = 1_000_000

  it("notifications rapides : budget plein de la passe (180 s)", () => {
    const now = start + 5_000
    expect(campaignPassDeadline(start, now)).toBe(now + CAMPAIGN_PASS_BUDGET_MS)
  })

  it("notifications longues (150 s) : l'échéance reste sous 280 s depuis le début de la route", () => {
    const now = start + 150_000
    expect(campaignPassDeadline(start, now)).toBe(start + CAMPAIGN_ROUTE_BUDGET_MS)
    expect(campaignPassDeadline(start, now) - start).toBeLessThan(300_000)
  })

  it("notifications ayant tout consommé : échéance déjà passée, rien n'est réclamé", () => {
    const now = start + 290_000
    expect(campaignPassDeadline(start, now)).toBeLessThanOrEqual(now)
  })

  it("budget de route inférieur à maxDuration (300 s) avec marge", () => {
    expect(CAMPAIGN_ROUTE_BUDGET_MS).toBeLessThanOrEqual(280_000)
    expect(CAMPAIGN_PASS_BUDGET_MS).toBeLessThan(CAMPAIGN_ROUTE_BUDGET_MS)
  })
})
