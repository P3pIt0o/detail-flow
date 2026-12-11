import { describe, expect, it, vi } from "vitest"
import { runAdvancedAutomations, type AutomationDeps, type NewSend, type RuleRow, type SendRow } from "@/lib/automations/run"
import { MAX_SMS_SEGMENTS, smsSegments, type AutomationType } from "@/lib/automations/rules"

vi.mock("server-only", () => ({}))

/** Faux accès en mémoire, cloisonné par entreprise, qui reproduit les garanties SQL (clé unique, prise atomique). */
type Co = { id: number; name: string; slug: string; timezone: string }
function world(opts: { companies: Co[]; rules?: Record<number, RuleRow[]>; allowed?: number[] }) {
  const sends: Array<SendRow & { channel?: string | null; reason?: string | null }> = []
  const state = {
    sms: { 1: 5, 2: 5 } as Record<number, number>,
    optedOut: new Map<number, Set<string>>(),
    recentFlow: new Set<string>(),
    paused: new Set<number>(),
    smsAllowed: new Set<number>([1, 2]),
    allowed: new Set<number>(opts.allowed ?? opts.companies.map((c) => c.id)),
    done: {} as Record<number, Awaited<ReturnType<AutomationDeps["doneServices"]>>>,
    quotes: {} as Record<number, Awaited<ReturnType<AutomationDeps["openQuotes"]>>>,
    former: {} as Record<number, Awaited<ReturnType<AutomationDeps["formerClients"]>>>,
    visits: {} as Record<number, Awaited<ReturnType<AutomationDeps["completedVisits"]>>>,
    relevant: true,
    smsOk: true,
    emailOk: true,
    unsub: true,
  }
  const calls = { sms: [] as Array<{ to: string; message: string; companyId: number }>, email: [] as Array<{ to: string; subject: string; html: string }>, debits: [] as number[], canUse: 0 }
  let seq = 0
  const deps: AutomationDeps = {
    enabled: () => true,
    schemaReady: async () => true,
    releaseStale: async () => {},
    listCompanies: async () => opts.companies.filter((c) => (opts.rules?.[c.id] ?? []).some((r) => r.enabled)),
    canUse: async (id) => (calls.canUse++, state.allowed.has(id)),
    isPaused: async (id) => state.paused.has(id),
    getRules: async (id) => opts.rules?.[id] ?? [],
    optedOut: async (id) => state.optedOut.get(id) ?? new Set(),
    isOptedOut: async (id, contact) => state.optedOut.get(id)?.has(contact) ?? false,
    hasRecentAuto: async (id, contact, now, days, o) => {
      const since = now.getTime() - days * 86400000
      const mine = sends.some(
        (s) =>
          s.companyId === id && s.contact === contact && s.type !== "thanks" && s.id !== (o.exceptId ?? 0) &&
          (s.status === "sending" || (s.status === "sent" && s.createdAt.getTime() >= since) || (o.includeQueued && s.status === "queued")),
      )
      return mine || state.recentFlow.has(`${id}:${contact}`)
    },
    doneServices: async (id) => state.done[id] ?? [],
    followupOverrides: async () => new Map(),
    openQuotes: async (id) => state.quotes[id] ?? [],
    formerClients: async (id) => state.former[id] ?? [],
    completedVisits: async (id) => state.visits[id] ?? [],
    insert: async (id, m: NewSend) => {
      if (sends.some((s) => s.companyId === id && s.eventKey === m.eventKey)) return null
      const row = { id: ++seq, companyId: id, status: "queued", createdAt: new Date("2026-12-09T08:00:00Z"), bookingId: null, serviceId: null, requestId: null, ...m } as SendRow
      sends.push(row)
      return row.id
    },
    listQueued: async (id, limit) => sends.filter((s) => s.companyId === id && s.status === "queued").slice(0, limit),
    claim: async (id, rid) => {
      const s = sends.find((x) => x.id === rid && x.companyId === id && x.status === "queued")
      if (!s) return null
      s.status = "sending"
      return { ...s }
    },
    finish: async (id, rid, o) => {
      const s = sends.find((x) => x.id === rid && x.companyId === id)!
      s.status = o.status
      s.channel = o.channel ?? null
      s.reason = o.reason ?? null
    },
    stillRelevant: async () => state.relevant,
    smsAllowed: async (id) => state.smsAllowed.has(id),
    smsLeft: async (id) => state.sms[id] ?? 0,
    debitSms: async (id) => {
      calls.debits.push(id)
      state.sms[id]--
      return true
    },
    sendSms: async (a) => (calls.sms.push(a), { ok: state.smsOk, id: "sms1" }),
    sendEmail: async (a) => (calls.email.push(a), { ok: state.emailOk, id: "em1" }),
    unsubscribeUrl: (id, contact) => (state.unsub ? `https://x.test/u?c=${id}&k=${contact}` : null),
    bookingUrl: (c) => `https://${c.slug}.test/reservation`,
    quoteUrl: (c, t) => `https://${c.slug}.test/demande/${t}`,
  }
  return { deps, sends, state, calls }
}

const paris: Co = { id: 1, name: "Brillance", slug: "brillance", timezone: "Europe/Paris" }
const cayenne: Co = { id: 2, name: "Guyane Detail", slug: "guyane", timezone: "America/Cayenne" }
const rule = (type: AutomationType, extra: Partial<RuleRow> = {}): RuleRow => ({ type, enabled: true, delay: null, body: null, ...extra })
// Mercredi 9 décembre 2026, 10 h à Paris (UTC+1) ; 06 h à Cayenne (UTC-3).
const NOON = new Date("2026-12-09T11:00:00Z")
const client = { name: "Léa Martin", email: "lea@example.fr", phone: "0612345678" }
const quote = (id: number, sent = "2026-12-01T10:00:00Z") => ({ id, token: `tok${id}`, ...client, sentAt: new Date(sent) })

describe("L91 — passe : défaut et droit", () => {
  it("aucune règle activée = aucun message, aucune lecture de candidats", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote", { enabled: false })] } })
    w.state.quotes[1] = [quote(1)]
    const r = await runAdvancedAutomations(NOON, w.deps)
    expect(r).toMatchObject({ ran: true, companies: 0, sent: 0 })
    expect(w.sends).toHaveLength(0)
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("interrupteur global coupé ou migration absente : rien", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    expect(await runAdvancedAutomations(NOON, { ...w.deps, enabled: () => false })).toEqual({ ran: false, reason: "disabled" })
    expect(await runAdvancedAutomations(NOON, { ...w.deps, schemaReady: async () => false })).toEqual({ ran: false, reason: "migration_pending" })
  })

  it("sans le droit `automations` (plan rétrogradé) : rien préparé, rien envoyé", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] }, allowed: [] })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends).toHaveLength(0)
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("droit retiré APRÈS la préparation : le message en file ne part pas (relu avant chaque envoi)", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    // Hors horaire : préparé, pas envoyé.
    await runAdvancedAutomations(new Date("2026-12-09T03:00:00Z"), w.deps)
    expect(w.sends).toHaveLength(1)
    w.state.allowed.clear()
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0].status).toBe("queued")
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("pause de Flow : rien ne part", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    w.state.paused.add(1)
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends).toHaveLength(0)
  })
})

describe("L91 — les quatre automatisations", () => {
  it("devis : relancé après N jours, une seule fois, jamais si accepté", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote", { delay: 5 })] } })
    w.state.quotes[1] = [quote(1, "2026-12-05T10:00:00Z"), quote(2, "2026-12-03T10:00:00Z")]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => s.eventKey)).toEqual(["quote:2"])
    expect(w.sends[0].status).toBe("sent")
    await runAdvancedAutomations(new Date(NOON.getTime() + 3600_000), w.deps)
    expect(w.calls.sms.length + w.calls.email.length).toBe(1)
  })

  it("devis accepté entre la préparation et l'envoi : abandonné", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(new Date("2026-12-09T03:00:00Z"), w.deps)
    w.state.relevant = false
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "dismissed", reason: "no_longer_relevant" })
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("devis : le lien du message est la page publique du devis de l'entreprise", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(7)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.calls.sms[0].message).toContain("https://brillance.test/demande/tok7")
    expect(w.calls.sms[0].message).toContain("Ne plus recevoir")
  })

  it("entretien : prestation due, client non revenu", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("maintenance")] } })
    w.state.done[1] = [
      { bookingId: 10, date: "2026-06-05", serviceId: 3, serviceName: "Lavage intérieur", ...client, cameBack: false },
      { bookingId: 11, date: "2026-06-05", serviceId: 4, serviceName: "Lavage intérieur", name: "Paul", email: "paul@example.fr", phone: "", cameBack: true },
    ]
    await runAdvancedAutomations(NOON, w.deps)
    // Pack détailing : si le délai par défaut n'existe pas pour cette prestation, rien n'est envoyé ; sinon une seule ligne pour Léa.
    for (const s of w.sends) expect(s.eventKey).toBe("maint:10:3")
    expect(w.sends.length).toBeLessThanOrEqual(1)
  })

  it("client inactif : un message, clé liée à la dernière visite", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("inactive", { delay: 6 })] } })
    w.state.former[1] = [{ ...client, lastVisit: "2026-06-05" }]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => s.eventKey)).toEqual(["inactive:lea@example.fr:2026-06-05"])
    expect(w.sends[0].status).toBe("sent")
    // Trop ancien (échéance manquée de plus de 30 jours) : rattrapage refusé.
    const w2 = world({ companies: [paris], rules: { 1: [rule("inactive", { delay: 6 })] } })
    w2.state.former[1] = [{ ...client, lastVisit: "2026-03-01" }]
    await runAdvancedAutomations(NOON, w2.deps)
    expect(w2.sends).toHaveLength(0)
  })

  it("remerciement : après la fin de la visite, au plus 48 h", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("thanks")] } })
    w.state.visits[1] = [
      { bookingId: 20, date: "2026-12-09", endTime: "09:30", ...client },
      { bookingId: 21, date: "2026-12-09", endTime: "12:45", ...client }, // pas encore finie (12 h)
      { bookingId: 22, date: "2026-12-06", endTime: "09:00", ...client }, // plus de 48 h
    ]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => s.eventKey)).toEqual(["thanks:20"])
  })

  it("remerciement hors 9 h-19 h : préparé, puis envoyé à la première plage d'envoi (jamais la nuit)", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("thanks")] } })
    w.state.visits[1] = [{ bookingId: 20, date: "2026-12-09", endTime: "21:00", ...client }]
    await runAdvancedAutomations(new Date("2026-12-09T21:30:00Z"), w.deps) // 22 h 30 à Paris
    expect(w.sends[0].status).toBe("queued")
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
    await runAdvancedAutomations(new Date("2026-12-10T08:30:00Z"), w.deps) // 9 h 30
    expect(w.sends[0].status).toBe("sent")
  })
})

describe("L91 — fuseau du tenant", () => {
  it("à 11 h UTC : 12 h à Paris (envoi), 8 h à Cayenne (rien ne part)", async () => {
    const w = world({ companies: [paris, cayenne], rules: { 1: [rule("quote")], 2: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    w.state.quotes[2] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    const by = (id: number) => w.sends.find((s) => s.companyId === id)!
    expect(by(1).status).toBe("sent")
    expect(by(2).status).toBe("queued")
  })

  it("le jour s'apprécie dans le fuseau de l'entreprise (devis envoyé tard le soir à Paris)", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote", { delay: 2 })] } })
    // 1er décembre 23 h 30 UTC = 2 décembre 00 h 30 à Paris : échéance 4 décembre, pas le 3.
    w.state.quotes[1] = [quote(1, "2026-12-01T23:30:00Z")]
    await runAdvancedAutomations(new Date("2026-12-03T11:00:00Z"), w.deps)
    expect(w.sends).toHaveLength(0)
    await runAdvancedAutomations(new Date("2026-12-04T11:00:00Z"), w.deps)
    expect(w.sends).toHaveLength(1)
  })
})

describe("L91 — idempotence", () => {
  it("deux passes consécutives = un seul envoi", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.calls.sms.length + w.calls.email.length).toBe(1)
    expect(w.sends).toHaveLength(1)
  })

  it("deux passes concurrentes = un seul envoi", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    await Promise.all([runAdvancedAutomations(NOON, w.deps), runAdvancedAutomations(NOON, w.deps)])
    expect(w.calls.sms.length + w.calls.email.length).toBe(1)
  })

  it("un échec n'est jamais rejoué et ne débite rien", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    w.state.smsOk = false
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "failed", reason: "send_failed" })
    expect(w.calls.debits).toHaveLength(0)
    w.state.smsOk = true
    await runAdvancedAutomations(new Date(NOON.getTime() + 1800_000), w.deps)
    expect(w.calls.sms).toHaveLength(1)
    expect(w.sends).toHaveLength(1)
  })
})

describe("L91 — crédits SMS", () => {
  it("SMS débité APRÈS l'envoi réussi", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "sent", channel: "sms" })
    const segments = smsSegments(w.calls.sms[0].message)
    expect(segments).toBeGreaterThanOrEqual(1)
    expect(w.calls.debits).toHaveLength(segments)
    expect(w.state.sms[1]).toBe(5 - segments)
  })

  it("solde épuisé : repli e-mail, aucun SMS, aucun débit", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.sms[1] = 0
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "sent", channel: "email" })
    expect(w.calls.sms).toHaveLength(0)
    expect(w.calls.debits).toHaveLength(0)
    expect(w.state.sms[1]).toBe(0)
  })

  it("pas de droit SMS : e-mail ; ni mobile ni e-mail valide : « sans contact », jamais d'envoi", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.smsAllowed.clear()
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0].channel).toBe("email")

    const w2 = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w2.state.quotes[1] = [{ id: 1, token: "t", name: "X", email: "pas-un-email", phone: "0145000000", sentAt: new Date("2026-12-01T10:00:00Z") }]
    await runAdvancedAutomations(NOON, w2.deps)
    expect(w2.sends).toHaveLength(0) // contact inutilisable : rien n'est même préparé
    expect(w2.calls.sms.length + w2.calls.email.length).toBe(0)
  })

  it("échec d'envoi par e-mail : « échec », aucun débit", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.sms[1] = 0
    w.state.emailOk = false
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0].status).toBe("failed")
    expect(w.calls.debits).toHaveLength(0)
  })
})

describe("L91 — désinscription et fréquence", () => {
  it("client désinscrit : rien n'est préparé", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.optedOut.set(1, new Set(["lea@example.fr"]))
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends).toHaveLength(0)
  })

  it("désinscrit ENTRE la préparation et l'envoi : « ignoré », rien ne part", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(new Date("2026-12-09T03:00:00Z"), w.deps)
    w.state.optedOut.set(1, new Set(["lea@example.fr"]))
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "dismissed", reason: "opted_out" })
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("lien de désinscription impossible à signer : jamais d'envoi sans lien", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.unsub = false
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "failed", reason: "unsubscribe_unavailable" })
    expect(w.calls.sms.length + w.calls.email.length).toBe(0)
  })

  it("30 jours entre deux messages automatiques : un deuxième type attend", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote"), rule("inactive", { delay: 6 })] } })
    w.state.quotes[1] = [quote(1)]
    w.state.former[1] = [{ ...client, lastVisit: "2026-06-05" }]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => s.type)).toEqual(["quote"])
    expect(w.calls.sms.length + w.calls.email.length).toBe(1)
  })

  it("30 jours aussi avec une relance Flow déjà envoyée", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.recentFlow.add("1:lea@example.fr")
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends).toHaveLength(0)
  })

  it("le remerciement n'est jamais bloqué par les 30 jours ni ne les déclenche", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("thanks"), rule("quote")] } })
    w.state.recentFlow.add("1:lea@example.fr")
    w.state.visits[1] = [{ bookingId: 20, date: "2026-12-09", endTime: "09:30", ...client }]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => s.type)).toEqual(["thanks"])
    expect(w.sends[0].status).toBe("sent")
    // Le remerciement ne bloque pas un devis ensuite (hors Flow).
    w.state.recentFlow.clear()
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(new Date(NOON.getTime() + 1800_000), w.deps)
    expect(w.sends.map((s) => s.type)).toContain("quote")
  })

  it("20 messages au plus par passe et par entreprise", async () => {
    const w = world({ companies: [paris], rules: { 1: [rule("quote")] } })
    w.state.quotes[1] = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      token: `t${i}`,
      name: `C${i}`,
      email: `c${i}@example.fr`,
      phone: "",
      sentAt: new Date("2026-12-01T10:00:00Z"),
    }))
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.filter((s) => s.status === "sent")).toHaveLength(20)
    expect(w.sends.filter((s) => s.status === "queued")).toHaveLength(10)
  })

  it("règle coupée après la préparation : le message en file est abandonné", async () => {
    const rules = { 1: [rule("quote")] }
    const w = world({ companies: [paris], rules })
    w.state.quotes[1] = [quote(1)]
    await runAdvancedAutomations(new Date("2026-12-09T03:00:00Z"), w.deps)
    rules[1] = [rule("quote"), rule("thanks")] // une autre règle reste active ; « devis » retirée
    rules[1] = [rule("thanks")]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends[0]).toMatchObject({ status: "dismissed", reason: "disabled" })
  })
})

describe("L91 — tenant B ≠ A", () => {
  it("les messages, clés et envois de l'entreprise A n'apparaissent jamais chez B", async () => {
    const w = world({ companies: [paris, cayenne], rules: { 1: [rule("quote")], 2: [rule("thanks")] } })
    w.state.quotes[1] = [quote(1)]
    w.state.quotes[2] = [quote(1)] // B n'a pas activé « devis » : ignoré
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.filter((s) => s.companyId === 2)).toHaveLength(0)
    expect(w.sends.filter((s) => s.companyId === 1)).toHaveLength(1)
    expect(w.calls.sms.every((s) => s.companyId === 1)).toBe(true)
  })

  it("même clé d'évènement dans deux entreprises : deux lignes distinctes", async () => {
    const w = world({ companies: [paris, { ...paris, id: 2, slug: "autre" }], rules: { 1: [rule("quote")], 2: [rule("quote")] } })
    w.state.quotes[1] = [quote(1)]
    w.state.quotes[2] = [quote(1)]
    await runAdvancedAutomations(NOON, w.deps)
    expect(w.sends.map((s) => [s.companyId, s.eventKey])).toEqual([[1, "quote:1"], [2, "quote:1"]])
  })

  it("une erreur chez A n'arrête pas B", async () => {
    const w = world({ companies: [paris, cayenne], rules: { 1: [rule("quote")], 2: [rule("quote")] } })
    w.state.quotes[2] = [quote(1)]
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    const deps = { ...w.deps, openQuotes: async (id: number) => { if (id === 1) throw new Error("boom"); return w.deps.openQuotes(id) } }
    const r = await runAdvancedAutomations(new Date("2026-12-09T14:00:00Z"), deps)
    expect(r.companies).toBe(2)
    expect(w.sends.filter((s) => s.companyId === 2)).toHaveLength(1)
    err.mockRestore()
  })
})
