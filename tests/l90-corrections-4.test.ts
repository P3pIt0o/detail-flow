import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { buildAudience, campaignSummary, classifyEmailFailure, type HistoryRow } from "@/lib/campaigns/core"
import { CAMPAIGN_CLAIM_SIZE, runCampaignPass, type ClaimedRecipient, type PassPorts } from "@/lib/campaigns/engine"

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

function fakePorts(total: number, send: PassPorts["sendEmail"]) {
  const queue = Array.from({ length: total }, (_, i) => recipient(i + 1))
  const claims: number[] = []
  const finished: [number, string][] = []
  const ports: PassPorts = {
    enabled: () => true,
    schemaReady: async () => true,
    markStale: async () => 0,
    activateDue: async () => 0,
    sendingCampaigns: async () => [{ id: 1, companyId: 7, channel: "email", subject: "Objet", body: "Bonjour" }],
    canUse: async () => true,
    company: async () => ({ name: "Lavage", timezone: "Europe/Paris", slug: "t", email: "pro@exemple.fr" }),
    cancelCampaign: async () => {},
    claim: async (_c, _id, _now, allowance) => {
      const batch = queue.splice(0, allowance(0))
      claims.push(batch.length)
      return batch
    },
    isUnsubscribed: async () => false,
    linkContext: () => ({ base: "https://exemple.fr", secret: "s".repeat(40) }),
    sendEmail: send,
    sendSms: async () => ({ ok: true }),
    finish: async (_c, id, outcome) => {
      finished.push([id, outcome])
    },
    completeIfDrained: async () => {},
  }
  return { ports, claims, finished }
}

describe("L90 — corrections de la 4e relecture", () => {
  it("un RDV à venir en attente d'acompte exclut des relances d'inactivité", () => {
    const row = (date: string, status: string): HistoryRow => ({
      email: "client@exemple.fr",
      phone: null,
      name: "Camille",
      date,
      status,
      isDemo: false,
      serviceIds: [],
    })
    const audience = (rows: HistoryRow[]) =>
      buildAudience({ rows, segment: "inactive_3m", channel: "email", today: "2026-12-01", unsubscribed: { emails: new Set(), phones: new Set() } })
        .recipients.length
    expect(audience([row("2026-01-10", "completed")])).toBe(1)
    expect(audience([row("2026-01-10", "completed"), row("2026-12-15", "pending_deposit")])).toBe(0)
    // Une demande jamais payée et passée n'est ni une visite ni un RDV à venir.
    expect(audience([row("2026-01-10", "completed"), row("2026-11-15", "pending_deposit")])).toBe(1)
    expect(audience([row("2026-01-10", "pending_deposit")])).toBe(0)
    const store = readFileSync(join(process.cwd(), "lib/campaigns/store.ts"), "utf8")
    expect(store).toContain("b.status IN ('confirmed', 'completed', 'pending_deposit')")
  })

  it("e-mails : réservation par petits paquets, réponse adressée au professionnel", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const pause = vi.fn(async () => {})
    const { ports, claims } = fakePorts(CAMPAIGN_CLAIM_SIZE * 2 + 3, send)
    const res = await runCampaignPass(NOW, ports, { pause })
    expect(res.sent).toBe(CAMPAIGN_CLAIM_SIZE * 2 + 3)
    expect(claims).toEqual([CAMPAIGN_CLAIM_SIZE, CAMPAIGN_CLAIM_SIZE, 3])
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ replyTo: "pro@exemple.fr" }))
    expect(pause).toHaveBeenCalledTimes(CAMPAIGN_CLAIM_SIZE * 2 + 3)
  })

  it("limite ou quota Resend : remis en attente (jamais « échec ») et la campagne s'arrête pour cette passe", async () => {
    const send = vi.fn(async () => ({ ok: false, error: "Too many requests. You can only make 2 requests per second." }))
    const { ports, claims, finished } = fakePorts(25, send)
    const res = await runCampaignPass(NOW, ports)
    expect(send).toHaveBeenCalledTimes(1)
    expect(res.failed).toBe(0)
    expect(res.deferred).toBe(CAMPAIGN_CLAIM_SIZE)
    expect(claims).toEqual([CAMPAIGN_CLAIM_SIZE])
    expect(finished.every(([, outcome]) => outcome === "retry")).toBe(true)
    expect(classifyEmailFailure("You have reached your daily email sending quota.")).toBe("retry")
    expect(classifyEmailFailure("RESEND_API_KEY manquante")).toBe("retry")
    expect(classifyEmailFailure("Invalid `to` field.")).toBe("failed")
  })

  it("une campagne en cours peut être arrêtée", () => {
    const summary = campaignSummary(
      { segment: "all", serviceName: null, channel: "sms", status: "sending", scheduledAt: NOW, recipientsCount: 5, sent: 1, failed: 0, uncertain: 0, unsubscribed: 0, pending: 4, bookingsFromLink: 0 },
      "Europe/Paris",
    )
    expect(summary.cancellable).toBe(true)
  })

  it("l'assistant n'annonce pas un SMS « dans les 30 prochaines minutes » la nuit ou le dimanche", () => {
    const wizard = readFileSync(join(process.cwd(), "components/admin/campaigns/campaign-wizard.tsx"), "utf8")
    expect(wizard).toContain("entre 8 h et 20 h, hors dimanche")
  })
})
