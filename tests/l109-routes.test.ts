import { createHmac } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

const unsubscribeAddress = vi.fn()
const store = {
  recordWebhookEvent: vi.fn(),
  forgetWebhookEvent: vi.fn(),
  blockEmail: vi.fn(),
  markDeliveryByMessageId: vi.fn(),
  complaintStats: vi.fn(),
  pause: vi.fn(),
}
vi.mock("@/lib/newsletter/store", () => ({ unsubscribeAddress, newsletterStore: store }))

import { createUnsubscribeToken } from "@/lib/newsletter/token"
import { COMPLAINT_RATE_LIMIT, handleResendEvent, verifyResendSignature } from "@/lib/newsletter/webhook"

const UNSUB = "https://www.detailflow.fr/api/newsletter/unsubscribe"
const route = () => import("@/app/api/newsletter/unsubscribe/route")
const webhook = () => import("@/app/api/webhooks/resend/route")

beforeEach(() => {
  vi.clearAllMocks()
  unsubscribeAddress.mockResolvedValue(undefined)
  store.recordWebhookEvent.mockResolvedValue(true)
  store.complaintStats.mockResolvedValue({ sent: 2000, complaints: 1 })
  store.markDeliveryByMessageId.mockResolvedValue(true)
})

describe("L109 — désinscription", () => {
  it("GET avec jeton valide → page avec un bouton, AUCUNE écriture", async () => {
    const t = createUnsubscribeToken("julie@garage.fr")!
    const res = await (await route()).GET(new Request(`${UNSUB}?t=${encodeURIComponent(t)}`))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain("julie@garage.fr")
    expect(html).toContain('method="post"')
    expect(html).toContain("Me désinscrire")
    expect(unsubscribeAddress).not.toHaveBeenCalled()
  })

  it("GET jeton falsifié → 400, aucune écriture", async () => {
    const res = await (await route()).GET(new Request(`${UNSUB}?t=abc.def`))
    expect(res.status).toBe(400)
    expect(unsubscribeAddress).not.toHaveBeenCalled()
  })

  it("POST « un clic » des messageries → désinscription immédiate", async () => {
    const t = createUnsubscribeToken("julie@garage.fr")!
    const body = new URLSearchParams({ "List-Unsubscribe": "One-Click" })
    const res = await (await route()).POST(new Request(`${UNSUB}?t=${encodeURIComponent(t)}`, { method: "POST", body }))
    expect(res.status).toBe(200)
    expect(unsubscribeAddress).toHaveBeenCalledWith("julie@garage.fr")
  })

  it("POST du bouton de la page → « C'est fait. »", async () => {
    const t = createUnsubscribeToken("julie@garage.fr")!
    const res = await (await route()).POST(new Request(UNSUB, { method: "POST", body: new URLSearchParams({ t }) }))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain("C&#39;est fait.")
    expect(unsubscribeAddress).toHaveBeenCalledWith("julie@garage.fr")
  })

  it("POST jeton falsifié → 400, aucune écriture", async () => {
    const t = createUnsubscribeToken("julie@garage.fr")!
    const forged = `${Buffer.from("paul@garage.fr").toString("base64url")}.${t.split(".")[1]}`
    const body = new URLSearchParams({ "List-Unsubscribe": "One-Click" })
    const res = await (await route()).POST(new Request(`${UNSUB}?t=${forged}`, { method: "POST", body }))
    expect(res.status).toBe(400)
    expect(unsubscribeAddress).not.toHaveBeenCalled()
  })
})

const SECRET_RAW = Buffer.from("resend-webhook-test-secret").toString("base64")
const WH_SECRET = `whsec_${SECRET_RAW}`
const sign = (id: string, ts: string, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(SECRET_RAW, "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`

function webhookRequest(body: string, opts: { id?: string; ts?: string; sig?: string } = {}) {
  const id = opts.id ?? "msg_1"
  const ts = opts.ts ?? String(Math.floor(Date.now() / 1000))
  return new Request("https://www.detailflow.fr/api/webhooks/resend", {
    method: "POST",
    body,
    headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": opts.sig ?? sign(id, ts, body) },
  })
}

describe("L109 — webhook Resend", () => {
  const complained = JSON.stringify({ type: "email.complained", data: { email_id: "re_1", to: ["Julie@Garage.fr"] } })

  it("sans secret configuré → 503, aucun effet", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET
    const res = await (await webhook()).POST(webhookRequest(complained))
    expect(res.status).toBe(503)
    expect(store.blockEmail).not.toHaveBeenCalled()
  })

  it("signature invalide ou horodatage trop ancien → 401, aucun effet", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WH_SECRET
    const bad = await (await webhook()).POST(webhookRequest(complained, { sig: "v1,AAAA" }))
    expect(bad.status).toBe(401)
    const old = String(Math.floor(Date.now() / 1000) - 3600)
    const stale = await (await webhook()).POST(webhookRequest(complained, { ts: old }))
    expect(stale.status).toBe(401)
    expect(store.recordWebhookEvent).not.toHaveBeenCalled()
    expect(store.blockEmail).not.toHaveBeenCalled()
  })

  it("taille annoncée trop grande → 413 avant toute lecture ni effet", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WH_SECRET
    const req = webhookRequest(complained)
    const big = new Request(req.url, {
      method: "POST",
      body: complained,
      headers: { ...Object.fromEntries(req.headers), "content-length": String(10 * 1024 * 1024) },
    })
    const res = await (await webhook()).POST(big)
    expect(res.status).toBe(413)
    expect(big.bodyUsed).toBe(false)
    expect(store.recordWebhookEvent).not.toHaveBeenCalled()
  })

  it("corps multi-octets au-delà de 256 Ko (en octets, sous la limite en caractères) → 413", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WH_SECRET
    const heavy = JSON.stringify({ type: "email.complained", data: { email_id: "re_1", to: ["a@b.fr"], pad: "é".repeat(150 * 1024) } })
    expect(heavy.length).toBeLessThan(256 * 1024)
    const res = await (await webhook()).POST(webhookRequest(heavy))
    expect(res.status).toBe(413)
    expect(store.recordWebhookEvent).not.toHaveBeenCalled()
  })

  it("signature valide → plainte bloquée", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WH_SECRET
    const res = await (await webhook()).POST(webhookRequest(complained))
    expect(res.status).toBe(200)
    expect(store.blockEmail).toHaveBeenCalledWith("julie@garage.fr", "complained")
    expect(store.pause).not.toHaveBeenCalled()
  })

  it("verifyResendSignature : plusieurs signatures, une valide suffit", () => {
    const body = "{}"
    const ts = String(Math.floor(Date.now() / 1000))
    expect(verifyResendSignature({ secret: WH_SECRET, id: "a", timestamp: ts, signature: `v1,xxx ${sign("a", ts, body)}`, body })).toBe(true)
    expect(verifyResendSignature({ secret: WH_SECRET, id: "a", timestamp: ts, signature: sign("a", ts, "{ }"), body })).toBe(false)
    expect(verifyResendSignature({ secret: WH_SECRET, id: null, timestamp: ts, signature: sign("a", ts, body), body })).toBe(false)
  })

  it("événement rejoué → sans effet", async () => {
    store.recordWebhookEvent.mockResolvedValueOnce(false)
    const r = await handleResendEvent("msg_1", JSON.parse(complained), store)
    expect(r).toBe("duplicate")
    expect(store.blockEmail).not.toHaveBeenCalled()
  })

  it("rebond définitif bloqué ; rebond temporaire ignoré", async () => {
    await handleResendEvent("e1", { type: "email.bounced", data: { to: ["a@b.fr"], bounce: { type: "Permanent" } } }, store)
    expect(store.blockEmail).toHaveBeenCalledWith("a@b.fr", "bounced")
    store.blockEmail.mockClear()
    expect(await handleResendEvent("e2", { type: "email.bounced", data: { to: ["c@d.fr"], bounce: { type: "Transient" } } }, store)).toBe("ignored")
    expect(store.blockEmail).not.toHaveBeenCalled()
  })

  it("seuil de plaintes au-delà de 0,1 % sur 30 jours → suspension automatique (limite exacte)", async () => {
    expect(COMPLAINT_RATE_LIMIT).toBe(0.001)
    store.complaintStats.mockResolvedValueOnce({ sent: 999, complaints: 1 })
    expect(await handleResendEvent("e3", JSON.parse(complained), store)).toBe("suspended")
    expect(store.pause).toHaveBeenCalledTimes(1)
    store.complaintStats.mockResolvedValueOnce({ sent: 1000, complaints: 1 })
    expect(await handleResendEvent("e4", JSON.parse(complained), store)).toBe("blocked")
    expect(store.pause).toHaveBeenCalledTimes(1)
  })

  it("moins de 1 000 envois sur 30 jours : une seule plainte suspend tout", async () => {
    store.complaintStats.mockResolvedValueOnce({ sent: 20, complaints: 1 })
    expect(await handleResendEvent("e7", JSON.parse(complained), store)).toBe("suspended")
    expect(store.pause).toHaveBeenCalledTimes(1)
  })

  it("plainte sans livraison de campagne (e-mail de réservation) → adresse bloquée, envois non suspendus", async () => {
    store.markDeliveryByMessageId.mockResolvedValueOnce(false)
    store.complaintStats.mockResolvedValue({ sent: 20, complaints: 1 })
    expect(await handleResendEvent("e8", JSON.parse(complained), store)).toBe("blocked")
    expect(store.blockEmail).toHaveBeenCalledWith("julie@garage.fr", "complained")
    expect(store.pause).not.toHaveBeenCalled()
  })

  it("échec d'un effet → événement oublié pour être retraité", async () => {
    store.blockEmail.mockRejectedValueOnce(new Error("db"))
    await expect(handleResendEvent("e5", JSON.parse(complained), store)).rejects.toThrow()
    expect(store.forgetWebhookEvent).toHaveBeenCalledWith("e5")
  })

  it("types non gérés ignorés sans écriture", async () => {
    expect(await handleResendEvent("e6", { type: "email.delivered" }, store)).toBe("ignored")
    expect(store.recordWebhookEvent).not.toHaveBeenCalled()
  })
})
