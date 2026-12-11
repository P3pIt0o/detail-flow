import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  createCampaign,
  previewCampaign,
  runCampaignPass,
  type CreatePorts,
  type PassPorts,
  type PersistArgs,
  type ClaimedRecipient,
  type DueCampaign,
} from "@/lib/campaigns/engine"
import { CAMPAIGNS_DISABLED_MESSAGE, CAMPAIGNS_LOCKED_MESSAGE, type HistoryRow } from "@/lib/campaigns/core"

const NOW = new Date("2026-11-27T10:00:00Z") // vendredi 11 h à Paris
const A = 1
const B = 2
const BASE = "https://www.detailflow.fr"
const SECRET = "x".repeat(40)

const hist = (email: string, phone: string, date = "2026-01-10", serviceIds = [10]): HistoryRow => ({
  email,
  phone,
  name: "Camille Martin",
  date,
  status: "completed",
  isDemo: false,
  serviceIds,
})

/* ------------------------------ Création ------------------------------ */

function makeCreatePorts(over: Partial<CreatePorts> = {}) {
  const balances = new Map<number, number>([
    [A, 0],
    [B, 1000],
  ])
  const features = new Map<number, Set<string>>([
    [A, new Set(["client_campaigns", "sms"])],
    [B, new Set(["client_campaigns", "sms"])],
  ])
  const persisted: PersistArgs[] = []
  let n = 0
  const ports: CreatePorts = {
    enabled: () => true,
    canUse: async (c, k) => features.get(c)?.has(k) ?? false,
    schemaReady: async () => true,
    company: async (c) => ({ name: c === A ? "Lavage A" : "Lavage B", timezone: "Europe/Paris", slug: `t${c}` }),
    serviceName: async (c, s) => (c === A && s === 10 ? "Lavage complet" : c === B && s === 20 ? "Polish" : null),
    history: vi.fn(async (c: number) =>
      c === A
        ? [hist("a1@ex.fr", "0611111111"), hist("a2@ex.fr", "0622222222")]
        : [hist("b1@ex.fr", "0633333333", "2026-01-10", [20])],
    ),
    unsubscribed: async () => ({ emails: new Set(), phones: new Set() }),
    balance: async (c) => balances.get(c) ?? 0,
    linkContext: () => ({ base: BASE, secret: SECRET }),
    newRef: () => `REF${String(++n).padStart(13, "0")}`,
    // Réservation atomique simulée : un seul gagnant si le solde ne couvre pas deux campagnes.
    persist: vi.fn(async (args: PersistArgs) => {
      const bal = balances.get(args.companyId) ?? 0
      if (args.creditsNeeded > bal) return { ok: false as const, reason: "insufficient_credits" as const, balance: bal }
      balances.set(args.companyId, bal - args.creditsNeeded)
      persisted.push(args)
      return { ok: true as const, campaignId: persisted.length }
    }),
    ...over,
  }
  return { ports, balances, features, persisted }
}

const smsInput = { segment: "all", channel: "sms", body: "Bonjour {prénom}, on se revoit ?", sendMode: "now", smsConsent: true }
const emailInput = { segment: "inactive_6m", channel: "email", subject: "Bonjour", body: "Bonjour {prénom}", sendMode: "now" }

describe("L90 — création : droits et interrupteur", () => {
  it("interrupteur éteint : refus clair, aucune lecture des clients", async () => {
    const { ports } = makeCreatePorts({ enabled: () => false })
    expect(await createCampaign(A, "u1", emailInput, ports, NOW)).toEqual({ ok: false, error: CAMPAIGNS_DISABLED_MESSAGE })
    expect(ports.history).not.toHaveBeenCalled()
  })

  it("offre sans le droit (Gratuit, Essentiel, Indépendant) : refus serveur, rien n'est créé", async () => {
    const { ports, features, persisted } = makeCreatePorts()
    features.set(A, new Set(["sms"]))
    expect(await createCampaign(A, "u1", emailInput, ports, NOW)).toEqual({ ok: false, error: CAMPAIGNS_LOCKED_MESSAGE })
    expect(await previewCampaign(A, emailInput, ports, NOW)).toEqual({ ok: false, error: CAMPAIGNS_LOCKED_MESSAGE })
    expect(persisted).toHaveLength(0)
  })

  it("SMS sans le droit `sms` : refus", async () => {
    const { ports, features } = makeCreatePorts()
    features.set(B, new Set(["client_campaigns"]))
    const r = await createCampaign(B, "u1", smsInput, ports, NOW)
    expect(r.ok).toBe(false)
  })

  it("migration absente : indisponible", async () => {
    const { ports } = makeCreatePorts({ schemaReady: async () => false })
    expect((await createCampaign(B, "u1", emailInput, ports, NOW)).ok).toBe(false)
  })

  it("lien de désinscription impossible : aucun envoi sans lien", async () => {
    const { ports, persisted } = makeCreatePorts({ linkContext: () => null })
    expect((await createCampaign(B, "u1", emailInput, ports, NOW)).ok).toBe(false)
    expect(persisted).toHaveLength(0)
  })
})

describe("L90 — création : tenants", () => {
  it("la prestation d'un autre tenant est refusée", async () => {
    const { ports, persisted } = makeCreatePorts()
    const r = await createCampaign(A, "u1", { ...emailInput, segment: "service", serviceId: "20" }, ports, NOW)
    expect(r).toEqual({ ok: false, error: "Prestation introuvable." })
    expect(persisted).toHaveLength(0)
  })

  it("les destinataires viennent uniquement du tenant appelant", async () => {
    const { ports, persisted } = makeCreatePorts()
    await createCampaign(B, "u1", emailInput, ports, NOW)
    expect(ports.history).toHaveBeenCalledWith(B)
    expect(persisted[0].companyId).toBe(B)
    expect(persisted[0].recipients.map((r) => r.email)).toEqual(["b1@ex.fr"])
  })

  it("le lien SMS est signé pour le tenant de la campagne", async () => {
    const { ports, persisted } = makeCreatePorts()
    await createCampaign(B, "u1", smsInput, ports, NOW)
    const r = persisted[0].recipients[0]
    expect(r.smsText).toContain(`${BASE}/api/campaigns/desinscription?r=${r.ref}&t=`)
    expect(r.smsText).toContain("Lavage B")
  })
})

describe("L90 — création : crédits SMS", () => {
  it("solde juste suffisant : accepté, crédits réservés en une fois", async () => {
    const { ports, balances, persisted } = makeCreatePorts()
    const preview = await previewCampaign(A, smsInput, ports, NOW)
    expect(preview.ok).toBe(true)
    const needed = preview.ok ? preview.creditsNeeded : 0
    expect(needed).toBeGreaterThanOrEqual(2)
    balances.set(A, needed)
    const r = await createCampaign(A, "u1", smsInput, ports, NOW)
    expect(r.ok).toBe(true)
    expect(balances.get(A)).toBe(0)
    expect(persisted[0].creditsNeeded).toBe(needed)
    expect(persisted[0].recipients.reduce((s, x) => s + x.creditsHeld, 0)).toBe(needed)
  })

  it("insuffisant d'un crédit : refus avec le nombre manquant, rien ne part", async () => {
    const { ports, balances, persisted } = makeCreatePorts()
    const preview = await previewCampaign(A, smsInput, ports, NOW)
    const needed = preview.ok ? preview.creditsNeeded : 0
    balances.set(A, needed - 1)
    const r = await createCampaign(A, "u1", smsInput, ports, NOW)
    expect(r).toEqual({
      ok: false,
      error: `Il vous manque 1 crédit SMS (${needed} nécessaires, ${needed - 1} disponibles). Aucun message n'a été envoyé.`,
      missingCredits: 1,
    })
    expect(persisted).toHaveLength(0)
    expect(balances.get(A)).toBe(needed - 1)
  })

  it("deux validations simultanées : une seule passe si le solde ne couvre qu'une campagne", async () => {
    const { ports, balances, persisted } = makeCreatePorts()
    const preview = await previewCampaign(A, smsInput, ports, NOW)
    const needed = preview.ok ? preview.creditsNeeded : 0
    balances.set(A, needed + 1)
    const [r1, r2] = await Promise.all([
      createCampaign(A, "u1", smsInput, ports, NOW),
      createCampaign(A, "u2", smsInput, ports, NOW),
    ])
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1)
    expect(persisted).toHaveLength(1)
    expect(balances.get(A)).toBe(1)
  })

  it("e-mail : aucun crédit SMS", async () => {
    const { ports, persisted } = makeCreatePorts()
    const r = await createCampaign(A, "u1", { ...emailInput, segment: "all" }, ports, NOW)
    expect(r.ok).toBe(true)
    expect(persisted[0].creditsNeeded).toBe(0)
  })

  it("aucun destinataire : refus explicite", async () => {
    const { ports } = makeCreatePorts({ history: vi.fn(async () => []) })
    expect(await createCampaign(B, "u1", emailInput, ports, NOW)).toEqual({
      ok: false,
      error: "Aucun client ne correspond à ce choix.",
    })
  })
})

/* -------------------------------- Passe -------------------------------- */

type FakeRecipient = ClaimedRecipient & { companyId: number; campaignId: number; status: string; attemptAt: Date | null }

function makePass(over: Partial<PassPorts> = {}) {
  const campaigns: (DueCampaign & { status: string })[] = []
  const recipients: FakeRecipient[] = []
  const sentLastHour = new Map<number, number>()
  const unsub = new Set<string>()
  const finished: { id: number; outcome: string }[] = []
  const cancelled: number[] = []
  const features = new Map<number, Set<string>>([
    [A, new Set(["client_campaigns", "sms"])],
    [B, new Set(["client_campaigns", "sms"])],
  ])
  const ports: PassPorts = {
    enabled: () => true,
    schemaReady: async () => true,
    markStale: async () => 0,
    activateDue: async () => 0,
    sendingCampaigns: async () => campaigns.filter((c) => c.status === "sending"),
    canUse: async (c, k) => features.get(c)?.has(k) ?? false,
    company: async (c) => ({ name: `Lavage ${c}`, timezone: "Europe/Paris", slug: `t${c}` }),
    cancelCampaign: async (_c, id) => {
      cancelled.push(id)
      const camp = campaigns.find((x) => x.id === id)
      if (camp) camp.status = "cancelled"
    },
    // Claim atomique simulé : passe pending → sending, plafonné par la limite horaire.
    claim: async (companyId, campaignId, now, allowance) => {
      const allow = allowance(sentLastHour.get(companyId) ?? 0)
      const batch = recipients
        .filter((r) => r.companyId === companyId && r.campaignId === campaignId && r.status === "pending")
        .slice(0, allow)
      for (const r of batch) {
        r.status = "sending"
        r.attemptAt = now
      }
      sentLastHour.set(companyId, (sentLastHour.get(companyId) ?? 0) + batch.length)
      return batch.map(({ id, ref, email, phone, name, smsText, creditsHeld }) => ({ id, ref, email, phone, name, smsText, creditsHeld }))
    },
    isUnsubscribed: async (_c, email, phone) => (email != null && unsub.has(email)) || (phone != null && unsub.has(phone)),
    linkContext: () => ({ base: BASE, secret: SECRET }),
    sendEmail: vi.fn(async () => ({ ok: true, id: "e" })),
    sendSms: vi.fn(async () => ({ ok: true, id: "s" })),
    finish: async (_c, id, outcome) => {
      finished.push({ id, outcome })
      const r = recipients.find((x) => x.id === id)
      if (r) r.status = outcome === "retry" ? "pending" : outcome
    },
    completeIfDrained: async (_c, id) => {
      if (!recipients.some((r) => r.campaignId === id && (r.status === "pending" || r.status === "sending"))) {
        const camp = campaigns.find((x) => x.id === id)
        if (camp) camp.status = "done"
      }
    },
    ...over,
  }
  const addCampaign = (id: number, companyId: number, channel: "email" | "sms", count: number) => {
    campaigns.push({ id, companyId, channel, subject: channel === "email" ? "Objet" : null, body: "Bonjour {prénom}", status: "sending" })
    for (let i = 0; i < count; i++) {
      const rid = recipients.length + 1
      recipients.push({
        id: rid,
        companyId,
        campaignId: id,
        ref: `R${String(rid).padStart(15, "0")}`,
        email: `c${rid}@ex.fr`,
        phone: `336000000${String(rid).padStart(2, "0")}`,
        name: "Camille",
        smsText: channel === "sms" ? "Lavage : Bonjour\nSe désinscrire : https://x" : null,
        creditsHeld: channel === "sms" ? 1 : 0,
        status: "pending",
        attemptAt: null,
      })
    }
  }
  return { ports, campaigns, recipients, sentLastHour, unsub, finished, cancelled, features, addCampaign }
}

describe("L90 — passe d'envoi", () => {
  let p: ReturnType<typeof makePass>
  beforeEach(() => {
    p = makePass()
  })

  it("interrupteur éteint : aucune lecture, aucun envoi", async () => {
    const sendingCampaigns = vi.fn(async () => [])
    const pp = makePass({ enabled: () => false, sendingCampaigns })
    expect(await runCampaignPass(NOW, pp.ports)).toMatchObject({ ran: false, reason: "disabled" })
    expect(sendingCampaigns).not.toHaveBeenCalled()
  })

  it("migration absente : rien", async () => {
    const pp = makePass({ schemaReady: async () => false })
    expect(await runCampaignPass(NOW, pp.ports)).toMatchObject({ ran: false, reason: "migration_pending" })
  })

  it("e-mail : envoi avec lien de clic et désinscription signés, campagne terminée", async () => {
    p.addCampaign(1, A, "email", 2)
    const r = await runCampaignPass(NOW, p.ports)
    expect(r).toMatchObject({ ran: true, sent: 2 })
    expect(p.ports.sendEmail).toHaveBeenCalledTimes(2)
    const html = (p.ports.sendEmail as ReturnType<typeof vi.fn>).mock.calls[0][0].html as string
    expect(html).toContain(`${BASE}/api/campaigns/desinscription?r=R000000000000001&amp;t=`)
    expect(html).toContain(`${BASE}/api/campaigns/lien?r=R000000000000001&amp;t=`)
    expect(p.campaigns[0].status).toBe("done")
  })

  it("deux passes concurrentes : chaque destinataire reçoit un seul message", async () => {
    p.addCampaign(1, A, "email", 5)
    await Promise.all([runCampaignPass(NOW, p.ports), runCampaignPass(NOW, p.ports)])
    const tos = (p.ports.sendEmail as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0].to)
    expect(tos).toHaveLength(5)
    expect(new Set(tos).size).toBe(5)
  })

  it("limite horaire : 95 déjà partis → 5 envoyés, le reste attend", async () => {
    p.addCampaign(1, A, "email", 20)
    p.sentLastHour.set(A, 95)
    const r = await runCampaignPass(NOW, p.ports)
    expect(r.sent).toBe(5)
    expect(p.recipients.filter((x) => x.status === "pending")).toHaveLength(15)
    expect(p.campaigns[0].status).toBe("sending")
  })

  it("la limite d'un tenant n'affecte pas l'autre", async () => {
    p.addCampaign(1, A, "email", 3)
    p.addCampaign(2, B, "email", 3)
    p.sentLastHour.set(A, 100)
    const r = await runCampaignPass(NOW, p.ports)
    expect(r.sent).toBe(3)
    expect(p.recipients.filter((x) => x.companyId === B && x.status === "sent")).toHaveLength(3)
  })

  it("SMS hors horaires (dimanche, 21 h) : rien n'est réclamé", async () => {
    p.addCampaign(1, A, "sms", 2)
    await runCampaignPass(new Date("2026-11-29T10:00:00Z"), p.ports)
    await runCampaignPass(new Date("2026-11-27T20:30:00Z"), p.ports)
    expect(p.ports.sendSms).not.toHaveBeenCalled()
    expect(p.recipients.every((x) => x.status === "pending")).toBe(true)
  })

  it("SMS : envoyé avec le texte figé (lien inclus) et le companyId", async () => {
    p.addCampaign(1, A, "sms", 1)
    await runCampaignPass(NOW, p.ports)
    expect(p.ports.sendSms).toHaveBeenCalledWith({ to: "33600000001", message: p.recipients[0].smsText, companyId: A })
  })

  it("désinscrit entre la validation et l'envoi : pas d'envoi, statut désinscrit (crédit rendu)", async () => {
    p.addCampaign(1, A, "sms", 2)
    p.unsub.add("33600000001")
    await runCampaignPass(NOW, p.ports)
    expect(p.finished).toContainEqual({ id: 1, outcome: "unsubscribed" })
    expect(p.ports.sendSms).toHaveBeenCalledTimes(1)
  })

  it("vérification de désinscription impossible : remis en attente, jamais envoyé", async () => {
    const pp = makePass({
      isUnsubscribed: async () => {
        throw new Error("db")
      },
    })
    pp.addCampaign(1, A, "email", 1)
    const r = await runCampaignPass(NOW, pp.ports)
    expect(pp.ports.sendEmail).not.toHaveBeenCalled()
    expect(pp.finished).toEqual([{ id: 1, outcome: "retry" }])
    expect(r.deferred).toBe(1)
  })

  it("échec net : « échec » (crédit rendu) ; coupure réseau : « à vérifier », pas de renvoi", async () => {
    const sendSms = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "Numéro de téléphone invalide." })
      .mockResolvedValueOnce({ ok: false, error: "Erreur réseau AllMySMS" })
      .mockRejectedValueOnce(new Error("boom"))
    const pp = makePass({ sendSms })
    pp.addCampaign(1, A, "sms", 3)
    const r = await runCampaignPass(NOW, pp.ports)
    expect(pp.finished.map((f) => f.outcome)).toEqual(["failed", "uncertain", "uncertain"])
    expect(r).toMatchObject({ failed: 1, uncertain: 2 })
    await runCampaignPass(NOW, pp.ports)
    expect(sendSms).toHaveBeenCalledTimes(3)
  })

  it("droit perdu avant l'envoi : campagne annulée (crédits rendus), rien ne part", async () => {
    p.addCampaign(1, A, "email", 2)
    p.features.set(A, new Set(["sms"]))
    await runCampaignPass(NOW, p.ports)
    expect(p.cancelled).toEqual([1])
    expect(p.ports.sendEmail).not.toHaveBeenCalled()
  })

  it("une erreur sur un tenant n'arrête pas les autres", async () => {
    p.addCampaign(1, A, "email", 1)
    p.addCampaign(2, B, "email", 1)
    const company = vi.fn(async (c: number) => {
      if (c === A) throw new Error("x")
      return { name: "B", timezone: "Europe/Paris", slug: "b" }
    })
    const pp = { ...p.ports, company }
    const r = await runCampaignPass(NOW, pp)
    expect(r.sent).toBe(1)
  })
})
