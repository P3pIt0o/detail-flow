import { beforeEach, describe, expect, it, vi } from "vitest"

const sendEmail = vi.fn(async (_a: unknown) => ({ ok: true }))
const recordFillRequest = vi.fn(async (_id: number) => ({ name: "WaxLab", email: "pro@garage.fr" }) as { name: string; email: string } | null)
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/send", () => ({ sendEmail: (a: unknown) => sendEmail(a) }))
vi.mock("@/lib/relances/store", () => ({ recordFillRequest: (id: number) => recordFillRequest(id) }))

import { GET, POST } from "@/app/api/relances/demande/route"
import { createFillToken, createUnsubscribeToken, verifyFillToken, verifyUnsubscribeToken } from "@/lib/newsletter/token"
import { relanceExpectedToday, runRelances, runScheduledRelances, type RelanceStore } from "@/lib/relances/run"
import type { Snapshot } from "@/lib/relances/rules"
import type { NewsletterMessage } from "@/lib/newsletter/send"

process.env.BETTER_AUTH_SECRET = "test-secret-for-relances-0123456789"
process.env.SUPER_ADMIN_EMAILS = "clement@detailflow.fr"

const MON = new Date("2026-12-14T09:00:00Z") // lundi 10 h à Paris
const CONFIG = { ready: true, from: "DetailFlow <news@mail.detailflow.fr>", accountFrom: "DetailFlow <news@mail.detailflow.fr>", missing: [], problems: [] }

const company = (id: number, over: Partial<Snapshot> = {}): Snapshot => ({
  companyId: id,
  name: `Garage ${id}`,
  slug: `garage-${id}`,
  status: "BETA",
  customSiteKey: null,
  createdAt: new Date(MON.getTime() - 30 * 86_400_000),
  ownerEmail: `pro${id}@garage.fr`,
  ownerName: "Marc Dupont",
  ownerVerified: true,
  ownerSuperAdmin: false,
  activated: true,
  serviceCount: 0,
  firstServiceAt: null,
  hoursDone: false,
  bookingCount: 0,
  bookingOpen: true,
  lastSeenAt: MON,
  paused: false,
  unsubscribed: false,
  fillRequested: false,
  visitKnown: true,
  sends: [],
  ...over,
})

type Row = { id: number; companyId: number; blocker: string; rank: number; email: string; dayKey: string; status: string }

function fakeStore(companies: Snapshot[], over: Partial<RelanceStore> = {}) {
  const rows: Row[] = []
  let seq = 0
  const store: RelanceStore = {
    isSendingEnabled: async () => true,
    hasPlannedCampaign: async () => false,
    countSendsOnDay: async (d) => rows.filter((r) => r.dayKey === d).length,
    isBlocked: async () => false,
    hadOtherEmail: async (email, d) => rows.some((r) => r.email === email && r.dayKey === d),
    hasSendForCompany: async (id, d) => rows.some((r) => r.companyId === id && r.dayKey === d),
    loadSnapshots: async (id) =>
      companies
        .filter((c) => id === undefined || c.companyId === id)
        .map((c) => ({
          ...c,
          sends: [...c.sends, ...rows.filter((r) => r.companyId === c.companyId).map((r) => ({ blocker: r.blocker as never, rank: r.rank, dayKey: r.dayKey }))],
        })),
    countBookingsSince: async () => 0,
    claimSend: async (input) => {
      if (rows.some((r) => r.companyId === input.companyId && r.blocker === input.blocker && r.rank === input.rank)) return null
      rows.push({ id: ++seq, ...input, status: "sending" })
      return seq
    },
    finishSend: async (_c, id, res) => void (rows.find((r) => r.id === id)!.status = res.ok ? "sent" : "failed"),
    releaseSend: async (_c, id) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
    ...over,
  }
  return { store, rows }
}

const sent: NewsletterMessage[] = []
const sender = async (m: NewsletterMessage) => {
  sent.push(m)
  return { ok: true, id: `msg-${sent.length}` }
}
const run = (store: RelanceStore, now = MON) => runRelances({ now, store, sender, config: CONFIG, replyTo: "clement@detailflow.fr" })

beforeEach(() => {
  sent.length = 0
  vi.clearAllMocks()
})

describe("L168 passage", () => {
  it("envoie une relance signée Clément ; un second passage n'envoie rien", async () => {
    const { store, rows } = fakeStore([company(1)])
    expect(await run(store)).toMatchObject({ status: "done", sent: 1 })
    expect(await run(store)).toMatchObject({ sent: 0 })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      to: "pro1@garage.fr",
      from: "Clément de DetailFlow <news@mail.detailflow.fr>",
      replyTo: "clement@detailflow.fr",
      idempotencyKey: "relance-1-services-1",
    })
    expect(sent[0].unsubscribeUrl).toContain("/api/newsletter/unsubscribe?t=")
    expect(rows.map((r) => r.status)).toEqual(["sent"])
  })

  it("au plus 20 par jour ; une seule fois par adresse", async () => {
    const many = fakeStore(Array.from({ length: 25 }, (_, i) => company(i + 1)))
    await run(many.store)
    await run(many.store)
    expect(sent).toHaveLength(20)
    sent.length = 0
    await run(fakeStore([company(1, { ownerEmail: "a@garage.fr" }), company(2, { ownerEmail: "a@garage.fr" })]).store)
    expect(sent).toHaveLength(1)
  })

  it("désinscrit, rebond, plainte, pause, autre e-mail du jour, suspendu, campagne : aucun envoi", async () => {
    for (const over of [
      { isBlocked: async () => true },
      { hadOtherEmail: async () => true },
      { isSendingEnabled: async () => false },
      { hasPlannedCampaign: async () => true },
    ]) {
      await run(fakeStore([company(1)], over).store)
    }
    await run(fakeStore([company(1, { paused: true })]).store)
    expect(sent).toHaveLength(0)
  })

  it("hors créneau : aucun accès base", async () => {
    const isSendingEnabled = vi.fn(async () => true)
    const { store } = fakeStore([company(1)], { isSendingEnabled })
    // mardi 10 h, lundi 9 h, lundi 11 h, samedi 10 h
    for (const at of ["2026-12-15T09:00:00Z", "2026-12-14T08:00:00Z", "2026-12-14T10:00:00Z", "2026-12-19T09:00:00Z"]) {
      expect(await run(store, new Date(at))).toMatchObject({ reason: "hors-fenetre" })
      expect(await runScheduledRelances(new Date(at))).toMatchObject({ reason: "hors-fenetre" })
    }
    expect(isSendingEnabled).not.toHaveBeenCalled()
  })

  it("blocage levé ou désinscription juste avant l'envoi : rien ne part, la place est rendue", async () => {
    let calls = 0
    const lifted = fakeStore([company(1)])
    const load = lifted.store.loadSnapshots
    lifted.store.loadSnapshots = async (id) => {
      const list = await load(id)
      return id === undefined ? list : list.map((c) => ({ ...c, serviceCount: 2, firstServiceAt: MON }))
    }
    await run(lifted.store)
    const late = fakeStore([company(1)], { isBlocked: async () => ++calls > 1 })
    await run(late.store)
    expect(sent).toHaveLength(0)
    expect([...lifted.rows, ...late.rows]).toEqual([])
  })

  it("panne d'envoi : place rendue ; adresse refusée : ligne gardée", async () => {
    const outage = fakeStore([company(1)])
    await runRelances({ now: MON, store: outage.store, sender: async () => ({ ok: false }), config: CONFIG })
    expect(outage.rows).toEqual([])
    const refused = fakeStore([company(1)])
    await runRelances({ now: MON, store: refused.store, sender: async () => ({ ok: false, recipientError: true }), config: CONFIG })
    expect(refused.rows.map((r) => r.status)).toEqual(["failed"])
  })

  it("conseil du jour : pas d'e-mail le jour d'une relance", async () => {
    const { store } = fakeStore([company(1), company(2, { paused: true })])
    expect(await relanceExpectedToday(1, new Date("2026-12-14T06:00:00Z"), store, true)).toBe(true)
    expect(await relanceExpectedToday(2, new Date("2026-12-14T06:00:00Z"), store, true)).toBe(false)
    await run(store)
    expect(await relanceExpectedToday(1, new Date("2026-12-14T15:00:00Z"), store, true)).toBe(true)
    expect(await relanceExpectedToday(1, new Date("2026-12-15T06:00:00Z"), store, true)).toBe(false)
  })
})

describe("L168 corrections de revue", () => {
  const early = new Date("2026-12-14T06:00:00Z")

  it("conseil du jour gardé si rien ne peut partir : bloqué, suspendu, campagne, plafond, non configuré", async () => {
    for (const over of [
      { isBlocked: async () => true },
      { isSendingEnabled: async () => false },
      { hasPlannedCampaign: async () => true },
      { countSendsOnDay: async () => 20 },
    ]) {
      expect(await relanceExpectedToday(1, early, fakeStore([company(1)], over).store, true)).toBe(false)
    }
    expect(await relanceExpectedToday(1, early, fakeStore([company(1)]).store, false)).toBe(false)
  })

  const gone = (over: Partial<Snapshot> = {}) =>
    company(1, { serviceCount: 2, hoursDone: true, bookingCount: 3, lastSeenAt: new Date(MON.getTime() - 20 * 86_400_000), ...over })

  it("pas revenu sans rien de neuf : message du rang 2, jamais « Il se passe des choses », puis rang 3", async () => {
    // Visite postérieure à toute nouveauté et aucune réservation depuis.
    const { store, rows } = fakeStore([gone({ lastSeenAt: new Date("2099-01-01T09:00:00Z") })])
    await run(store, new Date("2099-01-19T09:00:00Z"))
    expect(sent[0].subject).toBe("Ton espace t'attend")
    expect(rows.map((r) => r.rank)).toEqual([2])
    await run(store, new Date("2099-01-26T09:00:00Z"))
    expect(sent[1].subject).toBe("Quelque chose te bloque ?")
  })

  it("pas revenu avec du neuf : rang 1, sans la relance elle-même ni les sites sur mesure", async () => {
    await run(fakeStore([gone()]).store)
    expect(sent[0].subject).toBe("Il se passe des choses sur ton compte")
    expect(sent[0].text).toContain("Du nouveau :")
    expect(sent[0].text).not.toContain("Un coup de main pour démarrer")
    expect(sent[0].text).not.toContain("site sur mesure")
  })

  it("sans adresse de réponse configurée : les réponses vont au contact DetailFlow", async () => {
    await runRelances({ now: MON, store: fakeStore([company(1)]).store, sender, config: { ...CONFIG, from: null } })
    expect(sent[0].replyTo).toBe("contact@detailflow.fr")
  })
})

describe("L168 lien « remplis-les pour moi »", () => {
  const call = (method: "GET" | "POST", token: string) =>
    (method === "GET" ? GET : POST)(new Request(`https://x/api/relances/demande?t=${encodeURIComponent(token)}`, { method }))

  it("jeton expiré, falsifié ou de désinscription : refusé, rien n'est écrit", async () => {
    const good = createFillToken(7)!
    expect(verifyFillToken(good)).toBe(7)
    const expired = createFillToken(7, new Date(Date.now() - 31 * 86_400_000))!
    const forged = good.replace(/^7\./, "8.")
    for (const token of [expired, forged, createUnsubscribeToken("pro@garage.fr")!, "", "7.1.x"]) {
      expect((await call("POST", token)).status, token).toBe(400)
    }
    expect(verifyUnsubscribeToken(good)).toBeNull()
    expect(recordFillRequest).not.toHaveBeenCalled()
  })

  it("GET n'écrit rien ; POST enregistre et prévient Clément une seule fois", async () => {
    const token = createFillToken(7)!
    expect(await (await call("GET", token)).text()).toContain("<form")
    expect(recordFillRequest).not.toHaveBeenCalled()
    const done = await (await call("POST", token)).text()
    expect(done).toContain("Clément te recontacte aujourd")
    // Une fois dans le titre affiché, sans répétition en dessous (maquette).
    expect(done.split("<body")[1].match(/C&#39;est noté|C'est noté/g)).toHaveLength(1)
    expect(recordFillRequest).toHaveBeenCalledWith(7)
    expect(sendEmail).toHaveBeenCalledTimes(1)
    recordFillRequest.mockResolvedValueOnce(null)
    await call("POST", token)
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })
})
