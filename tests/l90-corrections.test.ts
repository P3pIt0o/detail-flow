/**
 * L90 — corrections de la boucle de revue 1.
 *  - un compte ancien (licensePlan NULL, « LEGACY ») n'a PAS les campagnes : la fiche
 *    les réserve à Performance et Équipe (FOUNDER dérivé) ;
 *  - la passe d'envoi respecte un budget de temps : rien n'est réclamé quand il est
 *    épuisé, et les destinataires déjà réclamés mais non traités repassent « en attente »
 *    (jamais « à vérifier », donc crédit SMS jamais perdu par un délai dépassé) ;
 *  - libellés honnêtes (« Tous mes clients ayant déjà réservé », « suite dans les
 *    prochaines heures »).
 */
import { describe, it, expect, vi } from "vitest"
import { readFileSync } from "node:fs"
import { campaignFeatureAllowed } from "@/lib/campaigns/access"
import { runCampaignPass, type PassPorts, type ClaimedRecipient } from "@/lib/campaigns/engine"
import { SEGMENT_LABELS } from "@/lib/campaigns/core"
import type { LicenseContext } from "@/lib/licensing/resolver"

const NOW = new Date("2026-11-27T10:00:00Z")
const ctx = (plan: LicenseContext["plan"], overrides: LicenseContext["overrides"] = []): LicenseContext => ({
  plan,
  generation: plan ? "LIFETIME_V1" : null,
  overrides,
})

describe("L90 — droits : un compte ancien n'a pas les campagnes", () => {
  it("LEGACY (plan NULL) : refusé pour client_campaigns", () => {
    expect(campaignFeatureAllowed(ctx(null), "client_campaigns", NOW)).toBe(false)
  })
  it("LEGACY : refusé aussi pour le SMS de campagne", () => {
    expect(campaignFeatureAllowed(ctx(null), "sms", NOW)).toBe(false)
  })
  it("entreprise introuvable : refusé", () => {
    expect(campaignFeatureAllowed(null, "client_campaigns", NOW)).toBe(false)
  })
  it("offre unique : payants (dont anciens Indépendant) et Fondateur acceptés ; Gratuit, Essentiel : refusés", () => {
    for (const p of ["PRO", "BUSINESS", "ENTERPRISE", "FOUNDER"] as const)
      expect(campaignFeatureAllowed(ctx(p), "client_campaigns", NOW)).toBe(true)
    for (const p of ["FREE", "ESSENTIAL"] as const)
      expect(campaignFeatureAllowed(ctx(p), "client_campaigns", NOW)).toBe(false)
  })
  it("plan inconnu en base : refusé (fail closed)", () => {
    expect(campaignFeatureAllowed(ctx("BIDON" as LicenseContext["plan"]), "client_campaigns", NOW)).toBe(false)
  })
})

function passWith(count: number, over: Partial<PassPorts> = {}) {
  const recipients = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    ref: `R${String(i + 1).padStart(15, "0")}`,
    email: `c${i + 1}@ex.fr`,
    phone: null,
    name: "Camille",
    smsText: null,
    creditsHeld: 0,
    status: "pending",
  }))
  const finished: { id: number; outcome: string }[] = []
  const claim = vi.fn(async () => {
    const batch = recipients.filter((r) => r.status === "pending")
    for (const r of batch) r.status = "sending"
    return batch.map(({ status: _s, ...r }) => r as ClaimedRecipient)
  })
  const ports: PassPorts = {
    enabled: () => true,
    schemaReady: async () => true,
    markStale: async () => 0,
    activateDue: async () => 0,
    sendingCampaigns: async () => [{ id: 1, companyId: 1, channel: "email", subject: "Objet", body: "Bonjour" }],
    canUse: async () => true,
    company: async () => ({ name: "Lavage", timezone: "Europe/Paris", slug: "t" }),
    cancelCampaign: async () => {},
    claim,
    isUnsubscribed: async () => false,
    linkContext: () => ({ base: "https://www.detailflow.fr", secret: "x".repeat(40) }),
    sendEmail: vi.fn(async () => ({ ok: true, id: "e" })),
    sendSms: vi.fn(async () => ({ ok: true, id: "s" })),
    finish: async (_c, id, outcome) => {
      finished.push({ id, outcome })
      const r = recipients.find((x) => x.id === id)
      if (r) r.status = outcome === "retry" ? "pending" : outcome
    },
    completeIfDrained: async () => {},
    ...over,
  }
  return { ports, recipients, finished, claim }
}

describe("L90 — passe : budget de temps", () => {
  it("budget épuisé avant la campagne : rien n'est réclamé", async () => {
    const p = passWith(3)
    const r = await runCampaignPass(NOW, p.ports, { timeLeftMs: () => 0 })
    expect(p.claim).not.toHaveBeenCalled()
    expect(r.sent).toBe(0)
  })

  it("budget épuisé en cours de lot : le reste repasse « en attente », jamais « à vérifier »", async () => {
    const p = passWith(5)
    let left = 3
    // 1 contrôle avant la campagne + 2 envois possibles, puis budget épuisé.
    const r = await runCampaignPass(NOW, p.ports, { timeLeftMs: () => (left-- > 0 ? 60_000 : 0) })
    expect(r.sent).toBe(2)
    expect(r.deferred).toBe(3)
    expect(p.ports.sendEmail).toHaveBeenCalledTimes(2)
    expect(p.recipients.filter((x) => x.status === "pending")).toHaveLength(3)
    expect(p.finished.some((f) => f.outcome === "uncertain")).toBe(false)
  })

  it("sans option : la passe garde son comportement (tout est envoyé)", async () => {
    const p = passWith(4)
    const r = await runCampaignPass(NOW, p.ports)
    expect(r.sent).toBe(4)
  })
})

describe("L90 — libellés honnêtes", () => {
  it("le segment « tous » dit qu'il s'agit des clients ayant déjà réservé", () => {
    expect(SEGMENT_LABELS.all).toBe("Tous mes clients ayant déjà réservé")
  })
  it("l'historique n'annonce plus « suite dans l'heure »", () => {
    const src = readFileSync("lib/campaigns/core.ts", "utf8")
    expect(src).not.toContain("suite dans l'heure")
    expect(src).toContain("suite dans les prochaines heures")
  })
  it("le cron des notifications fixe une durée maximale", () => {
    const src = readFileSync("app/api/cron/notifications/route.ts", "utf8")
    expect(src).toMatch(/export const maxDuration = \d+/)
  })
})
