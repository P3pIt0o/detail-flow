import { describe, expect, it, vi } from "vitest"
import { campaignGlobalEmailLimit, CAMPAIGN_HOURLY_LIMIT, type HistoryRow } from "@/lib/campaigns/core"
import { runCampaignPass, type ClaimedRecipient, type DueCampaign, type PassPorts } from "@/lib/campaigns/engine"

const NOW = new Date("2026-12-01T10:00:00Z")

const recipient = (id: number): ClaimedRecipient => ({
  id,
  ref: `ref-${id}`,
  email: `client${id}@exemple.fr`,
  phone: null,
  name: "Camille",
  smsText: null,
  creditsHeld: 0,
})

const visit = (id: number, date: string, status = "completed"): HistoryRow => ({
  email: `client${id}@exemple.fr`,
  phone: null,
  name: "Camille",
  date,
  status,
  isDemo: false,
  serviceIds: [],
})

function fakePorts(campaign: Partial<DueCampaign>, history: HistoryRow[], companyStatus = "ACTIVE") {
  const queue = [recipient(1), recipient(2)]
  const finished: [number, string][] = []
  const cancelled: number[] = []
  const send = vi.fn(async () => ({ ok: true }))
  const ports: PassPorts = {
    enabled: () => true,
    schemaReady: async () => true,
    markStale: async () => 0,
    activateDue: async () => 0,
    sendingCampaigns: async () => [{ id: 1, companyId: 7, channel: "email", subject: "Objet", body: "Bonjour", ...campaign }],
    canUse: async () => true,
    company: async () => ({ name: "Lavage", timezone: "Europe/Paris", slug: "t", status: companyStatus }),
    history: async () => history,
    cancelCampaign: async (_c, id) => {
      cancelled.push(id)
    },
    claim: async () => queue.splice(0),
    isUnsubscribed: async () => false,
    linkContext: () => ({ base: "https://exemple.fr", secret: "s".repeat(40) }),
    sendEmail: send,
    sendSms: async () => ({ ok: true }),
    finish: async (_c, id, outcome) => {
      finished.push([id, outcome])
    },
    completeIfDrained: async () => {},
  }
  return { ports, finished, cancelled, send }
}

describe("L90 — corrections de la dernière relecture", () => {
  it("relance d'inactivité : un client revenu ou ayant repris RDV depuis la validation n'est pas relancé", async () => {
    for (const comeback of [visit(1, "2026-11-20"), visit(1, "2026-12-20", "confirmed")]) {
      const { ports, finished, send } = fakePorts({ segment: "inactive_3m" }, [visit(1, "2026-01-10"), comeback, visit(2, "2026-01-10")])
      const res = await runCampaignPass(NOW, ports)
      expect(finished).toEqual([
        [1, "cancelled"],
        [2, "sent"],
      ])
      expect(send).toHaveBeenCalledTimes(1)
      expect(res.failed).toBe(0)
    }
  })

  it("campagne « tous les clients » : une visite récente ne retire personne", async () => {
    const { ports, send } = fakePorts({ segment: "all" }, [visit(1, "2026-11-20"), visit(2, "2026-01-10")])
    await runCampaignPass(NOW, ports)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("compte suspendu ou archivé : campagne annulée, rien ne part", async () => {
    for (const status of ["SUSPENDED", "ARCHIVED"]) {
      const { ports, cancelled, send } = fakePorts({ segment: "all" }, [], status)
      await runCampaignPass(NOW, ports)
      expect(cancelled).toEqual([1])
      expect(send).not.toHaveBeenCalled()
    }
  })

  it("plafond global d'e-mails : valeur par défaut prudente, réglable, valeur invalide ignorée", () => {
    expect(campaignGlobalEmailLimit({})).toBe(CAMPAIGN_HOURLY_LIMIT)
    expect(campaignGlobalEmailLimit({ CAMPAIGNS_EMAIL_HOURLY_LIMIT: "250" })).toBe(250)
    for (const bad of ["", "0", "-5", "abc", "1.5"]) {
      expect(campaignGlobalEmailLimit({ CAMPAIGNS_EMAIL_HOURLY_LIMIT: bad })).toBe(CAMPAIGN_HOURLY_LIMIT)
    }
  })
})
