import { describe, expect, it, vi } from "vitest"
import { runAdvancedAutomations, type AutomationDeps } from "@/lib/automations/run"
import { AUTOMATION_TYPES, MAX_SMS_SEGMENTS, buildAutomationMessage, smsSegments, toGsmFriendly } from "@/lib/automations/rules"
import { journalLine } from "@/lib/automations/journal"

vi.mock("server-only", () => ({}))

const NOON = new Date("2026-12-09T11:00:00Z")
const co = { id: 1, name: "Brillance", slug: "b", timezone: "Europe/Paris" }

function deps(over: Partial<AutomationDeps> & { body?: string | null; left?: number; type?: "quote" | "maintenance" }) {
  const sent = { sms: [] as string[], email: 0, debits: 0, rows: [] as Array<{ status: string }> }
  const d: AutomationDeps = {
    enabled: () => true,
    schemaReady: async () => true,
    releaseStale: async () => {},
    listCompanies: async () => [co],
    canUse: async () => true,
    isPaused: async () => false,
    getRules: async () => [{ type: over.type ?? "quote", enabled: true, delay: null, body: over.body ?? null }],
    optedOut: async () => new Set(),
    isOptedOut: async () => false,
    hasRecentAuto: async () => false,
    doneServices: async () => [],
    followupOverrides: async () => new Map(),
    openQuotes: async () => [{ id: 1, token: "t", name: "Léa", email: "lea@example.fr", phone: "0612345678", sentAt: new Date("2026-12-01T10:00:00Z") }],
    formerClients: async () => [],
    completedVisits: async () => [],
    insert: async (_c, m) => {
      const row = { id: 1, companyId: 1, status: "queued", createdAt: NOON, bookingId: null, serviceId: null, requestId: m.requestId ?? null, ...m }
      sent.rows.push(row)
      return 1
    },
    listQueued: async () => sent.rows.filter((r) => r.status === "queued") as never,
    claim: async () => ((sent.rows[0].status = "sending"), sent.rows[0] as never),
    finish: async (_c, _i, o) => void (sent.rows[0].status = o.status),
    stillRelevant: async () => true,
    smsAllowed: async () => true,
    smsLeft: async () => over.left ?? 10,
    debitSms: async () => (sent.debits++, true),
    sendSms: async (a) => (sent.sms.push(a.message), { ok: true }),
    sendEmail: async () => (sent.email++, { ok: true }),
    unsubscribeUrl: () => "https://x.test/u?c=1&k=lea%40example.fr&t=abcdefabcdefabcdefabcdefabcdef12",
    bookingUrl: () => "https://b.test/reservation",
    quoteUrl: (_c, t) => `https://b.test/demande/${t}`,
    ...over,
  }
  return { d, sent }
}

describe("L91 — SMS longs : segments débités ou repli e-mail", () => {
  it("segments : 160 = 1, 161 = 2, 306 = 2, 307 = 3", () => {
    expect(smsSegments("a".repeat(160))).toBe(1)
    expect(smsSegments("a".repeat(161))).toBe(2)
    expect(smsSegments("a".repeat(306))).toBe(2)
    expect(smsSegments("a".repeat(307))).toBe(3)
  })

  it("Unicode (« — », ê, emoji) : 70 caractères seul, 67 par segment", () => {
    expect(smsSegments("é".repeat(70))).toBe(1)
    expect(smsSegments("ê".repeat(70))).toBe(1)
    expect(smsSegments("ê".repeat(71))).toBe(2)
    expect(smsSegments("a".repeat(69) + "—")).toBe(1)
    expect(smsSegments("a".repeat(70) + "—")).toBe(2)
    expect(smsSegments("a".repeat(134) + "ô")).toBe(3)
    expect(smsSegments("€".repeat(81))).toBe(2) // extension GSM : 2 unités chacun
  })

  it("les textes préremplis restent en GSM-7 une fois ramenés (tiret, accents)", () => {
    for (const type of AUTOMATION_TYPES) {
      const m = buildAutomationMessage({
        type,
        body: null,
        vars: { prenom: "Léa", entreprise: "Brillance", prestation: "Lavage", lien: "https://b.test/r" },
        unsubscribeUrl: "https://x.test/u",
      })
      expect(m.text).not.toMatch(/[—ôêâîûç]/)
      expect(smsSegments(m.text)).toBeLessThanOrEqual(MAX_SMS_SEGMENTS)
    }
    expect(toGsmFriendly("bientôt — l’entretien")).toBe("bientot - l'entretien")
  })

  it("un SMS de plusieurs segments débite autant de crédits, après l'envoi", async () => {
    const { d, sent } = deps({})
    await runAdvancedAutomations(NOON, d)
    expect(sent.sms).toHaveLength(1)
    expect(sent.debits).toBe(smsSegments(sent.sms[0]))
  })

  it("solde inférieur au nombre de segments : e-mail, aucun SMS, aucun débit", async () => {
    const { d, sent } = deps({ left: 1 })
    await runAdvancedAutomations(NOON, d)
    expect(sent.sms).toHaveLength(0)
    expect(sent.email).toBe(1)
    expect(sent.debits).toBe(0)
  })

  it("texte de 500 caractères (plus de 3 segments) : e-mail même avec un gros solde", async () => {
    const { d, sent } = deps({ body: "x".repeat(500), left: 100 })
    await runAdvancedAutomations(NOON, d)
    expect(smsSegments("x".repeat(500) + " Ne plus recevoir : https://x.test/u")).toBeGreaterThan(MAX_SMS_SEGMENTS)
    expect(sent.sms).toHaveLength(0)
    expect(sent.email).toBe(1)
    expect(sent.debits).toBe(0)
  })
})

describe("L91 — entretien : délai jamais choisi par le pro (L136)", () => {
  it("un délai proposé d'office qui demande l'accord du pro n'est jamais envoyé automatiquement", async () => {
    const { getAutomationPack } = await import("@/lib/flow/automation/pack")
    const pack = getAutomationPack()
    const candidate = ["Céramique", "Lavage intérieur", "Polish", "Rénovation phares", "Traitement cuir", "Protection", "Nettoyage"].find(
      (n) => pack.defaultFollowupNeedsApproval(n) && pack.defaultFollowupMonths(n),
    )
    expect(candidate, "aucune prestation à approuver dans le pack : le test ne prouverait rien").toBeTruthy()
    if (!candidate) return
    const months = pack.defaultFollowupMonths(candidate)!
    const date = new Date(NOON)
    date.setMonth(date.getMonth() - months)
    const ymd = date.toISOString().slice(0, 10)
    const { d, sent } = deps({
      type: "maintenance",
      openQuotes: async () => [],
      doneServices: async () => [{ bookingId: 1, date: ymd, serviceId: 9, serviceName: candidate, name: "Léa", email: "lea@example.fr", phone: "", cameBack: false }],
    })
    await runAdvancedAutomations(NOON, d)
    expect(sent.rows).toHaveLength(0)
    // Une fois le délai choisi par le pro, il part.
    const chosen = deps({
      type: "maintenance",
      openQuotes: async () => [],
      followupOverrides: async () => new Map([[9, months]]),
      doneServices: async () => [{ bookingId: 1, date: ymd, serviceId: 9, serviceName: candidate, name: "Léa", email: "lea@example.fr", phone: "", cameBack: false }],
    })
    await runAdvancedAutomations(NOON, chosen.d)
    expect(chosen.sent.rows).toHaveLength(1)
  })
})

describe("L91 — journal : les messages non envoyés disent pourquoi", () => {
  const at = new Date("2026-03-12T10:00:00Z")
  it("« ignoré » avec le motif", () => {
    expect(journalLine({ type: "quote", status: "dismissed", channel: null, reason: "opted_out", at }, "Europe/Paris")).toBe("Relance de devis non envoyée : client désinscrit")
    expect(journalLine({ type: "maintenance", status: "dismissed", channel: null, reason: "no_longer_relevant", at }, "Europe/Paris")).toBe("Rappel d'entretien non envoyé : plus d'actualité")
    expect(journalLine({ type: "inactive", status: "queued", channel: null, at }, "Europe/Paris")).toBe("Relance de client inactif prévue")
  })
})
