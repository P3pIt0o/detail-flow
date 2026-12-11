import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { campaignSummary } from "@/lib/campaigns/core"
import { runCampaignPass, CAMPAIGN_CLAIM_SIZE, type DueCampaign, type PassPorts } from "@/lib/campaigns/engine"

const NOW = new Date("2026-12-01T10:00:00Z")

/** Deux entreprises, un quota commun de `quota` e-mails ; renvoie l'ordre des paquets servis. */
async function served(campaigns: { id: number; companyId: number }[], quota: number) {
  const order: number[] = []
  let left = quota
  let next = 0
  const ports: PassPorts = {
    enabled: () => true,
    schemaReady: async () => true,
    markStale: async () => 0,
    activateDue: async () => 0,
    sendingCampaigns: async () =>
      campaigns.map((c): DueCampaign => ({ ...c, channel: "email", subject: "Objet", body: "Bonjour", segment: "all" })),
    canUse: async () => true,
    company: async () => ({ name: "Lavage", timezone: "Europe/Paris", slug: "t", status: "ACTIVE" }),
    history: async () => [],
    cancelCampaign: async () => {},
    claim: async (_companyId, campaignId) => {
      const n = Math.min(CAMPAIGN_CLAIM_SIZE, left)
      left -= n
      if (n > 0) order.push(campaignId)
      return Array.from({ length: n }, () => ({
        id: ++next,
        ref: `ref-${next}`,
        email: `c${next}@exemple.fr`,
        phone: null,
        name: "Camille",
        smsText: null,
        creditsHeld: 0,
      }))
    },
    isUnsubscribed: async () => false,
    linkContext: () => ({ base: "https://exemple.fr", secret: "s".repeat(40) }),
    sendEmail: async () => ({ ok: true }),
    sendSms: async () => ({ ok: true }),
    finish: async () => {},
    completeIfDrained: async () => {},
  }
  await runCampaignPass(NOW, ports)
  return order
}

describe("L90 — partage du quota et annonces", () => {
  it("le quota commun est réparti : un paquet par entreprise à tour de rôle", async () => {
    const order = await served(
      [
        { id: 1, companyId: 7 },
        { id: 2, companyId: 8 },
      ],
      40,
    )
    expect(order).toEqual([1, 2, 1, 2])
  })

  it("une entreprise avec plusieurs campagnes n'a pas plusieurs parts", async () => {
    const order = await served(
      [
        { id: 1, companyId: 7 },
        { id: 2, companyId: 7 },
        { id: 3, companyId: 8 },
      ],
      40,
    )
    expect(order).toEqual([1, 3, 1, 3])
  })

  it("historique : les clients non relancés sont annoncés", () => {
    const base = {
      segment: "inactive_3m" as const,
      serviceName: null,
      channel: "email" as const,
      status: "done",
      scheduledAt: NOW,
      recipientsCount: 24,
      sent: 22,
      failed: 0,
      uncertain: 0,
      unsubscribed: 0,
      pending: 0,
      bookingsFromLink: 0,
    }
    expect(campaignSummary({ ...base, notRelaunched: 2 }, "Europe/Paris").detail).toContain("2 non relancés (revenus ou RDV pris)")
    expect(campaignSummary({ ...base, notRelaunched: 0 }, "Europe/Paris").detail).not.toContain("non relancé")
  })

  it("l'assistant ne promet aucun délai de départ et prévient que l'envoi peut être plus long", () => {
    const wizard = readFileSync(join(process.cwd(), "components/admin/campaigns/campaign-wizard.tsx"), "utf8")
    expect(wizard).not.toContain("30 prochaines minutes")
    expect(wizard).toContain("peut durer plus longtemps que prévu")
  })
})
