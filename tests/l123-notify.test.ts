import { beforeEach, describe, expect, it, vi } from "vitest"
import { notifyPushEvent, type NotifyDeps } from "@/lib/push/notify"
import type { PushRecipient } from "@/lib/push/store"
import { buildPushMessage, formatAppointment, isAllowedPushEndpoint, parseSubscriptionInput } from "@/lib/push/types"

/** L123 — envoi aux appareils : idempotence, 404/410, types désactivés, jamais d'exception. */

const vapid = { publicKey: "pk", privateKey: "sk", subject: "mailto:a@b.fr" }

function recipient(id: number, over: Partial<PushRecipient> = {}): PushRecipient {
  return { id, userId: `u${id}`, endpoint: `https://fcm.googleapis.com/x/${id}`, p256dh: "p", auth: "a", disabledTypes: [], ...over }
}

function makeDeps(recipients: PushRecipient[], over: Partial<NotifyDeps> = {}) {
  const claimed = new Set<string>()
  const deps = {
    vapid: () => vapid,
    listRecipients: vi.fn(async () => recipients),
    claimDelivery: vi.fn(async (c: number, k: string) => {
      const key = `${c}|${k}`
      if (claimed.has(key)) return false
      claimed.add(key)
      return true
    }),
    hasDelivery: vi.fn(async (c: number, k: string) => claimed.has(`${c}|${k}`)),
    loadBookingSlot: vi.fn(async () => ({ date: "2026-12-03", startTime: "14:00" })),
    removeSubscriptionById: vi.fn(async () => {}),
    send: vi.fn(async () => ({ status: 201 })),
    ...over,
  }
  return deps as typeof deps & NotifyDeps
}

const created = { kind: "booking_created", companyId: 1, bookingId: 10 } as const
const paid = { kind: "booking_paid", companyId: 1, bookingId: 10 } as const

describe("notifyPushEvent", () => {
  beforeEach(() => vi.restoreAllMocks())

  it("envoie à chaque appareil le texte sans donnée personnelle", async () => {
    const deps = makeDeps([recipient(1), recipient(2)])
    await notifyPushEvent(created, deps)
    expect(deps.listRecipients).toHaveBeenCalledWith(1)
    expect(deps.loadBookingSlot).toHaveBeenCalledWith(1, 10)
    expect(deps.send).toHaveBeenCalledTimes(2)
    expect(vi.mocked(deps.send).mock.calls[0][1]).toEqual({
      title: "Nouvelle réservation",
      body: "Le 3 décembre à 14:00",
      url: "/admin/clients/reservation/10",
      tag: "booking-10",
    })
  })

  it("même réservation ou webhook rejoué = une seule notification", async () => {
    const deps = makeDeps([recipient(1)])
    await notifyPushEvent(paid, deps)
    await notifyPushEvent(paid, deps)
    await Promise.all([notifyPushEvent(created, deps), notifyPushEvent(created, deps)])
    expect(deps.send).toHaveBeenCalledTimes(2)
    expect(vi.mocked(deps.send).mock.calls[0][1]).toMatchObject({ title: "Nouvelle réservation, paiement reçu" })
  })

  it("paiement après une réservation déjà notifiée → « Paiement reçu »", async () => {
    const deps = makeDeps([recipient(1)])
    await notifyPushEvent(created, deps)
    await notifyPushEvent(paid, deps)
    expect(vi.mocked(deps.send).mock.calls[1][1]).toMatchObject({ title: "Paiement reçu" })
  })

  it("404/410 : abonnement supprimé ; autre erreur : conservé", async () => {
    const statuses: Record<string, number> = { "1": 410, "2": 404, "3": 500, "4": 0 }
    const deps = makeDeps([recipient(1), recipient(2), recipient(3), recipient(4)], {
      send: vi.fn(async (t: { endpoint: string }) => ({ status: statuses[t.endpoint.split("/").pop()!] })),
    })
    await notifyPushEvent(created, deps)
    expect(vi.mocked(deps.removeSubscriptionById).mock.calls).toEqual([
      [1, 1],
      [1, 2],
    ])
  })

  it("type désactivé non envoyé ; réservation payée envoyée si l'un des deux types est actif", async () => {
    const off = recipient(1, { disabledTypes: ["booking_created"] })
    const allOff = recipient(2, { disabledTypes: ["booking_created", "payment_received"] })
    const deps = makeDeps([off, allOff])
    await notifyPushEvent(created, deps)
    expect(deps.send).not.toHaveBeenCalled()
    expect(deps.claimDelivery).not.toHaveBeenCalled()
    await notifyPushEvent(paid, deps)
    expect(deps.send).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deps.send).mock.calls[0][0]).toMatchObject({ endpoint: off.endpoint })
  })

  it("sans clés VAPID : aucun accès base, aucun envoi", async () => {
    const deps = makeDeps([recipient(1)], { vapid: () => null })
    await notifyPushEvent(created, deps)
    expect(deps.listRecipients).not.toHaveBeenCalled()
    expect(deps.send).not.toHaveBeenCalled()
  })

  it("réservation d'une autre entreprise introuvable : rien n'est envoyé", async () => {
    const deps = makeDeps([recipient(1)], { loadBookingSlot: vi.fn(async () => null) })
    await notifyPushEvent(created, deps)
    expect(deps.send).not.toHaveBeenCalled()
  })

  it("échec base ou envoi : jamais d'exception (la réservation et le paiement ne cassent pas)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const missing = Object.assign(new Error("relation absente"), { code: "42P01" })
    await expect(
      notifyPushEvent(created, makeDeps([], { listRecipients: vi.fn(async () => Promise.reject(missing)) })),
    ).resolves.toBeUndefined()
    expect(spy).not.toHaveBeenCalled()
    await expect(
      notifyPushEvent(paid, makeDeps([recipient(1)], { send: vi.fn(async () => Promise.reject(new Error("boom"))) })),
    ).resolves.toBeUndefined()
    await expect(
      notifyPushEvent(paid, makeDeps([recipient(1)], { claimDelivery: vi.fn(async () => Promise.reject(new Error("db"))) })),
    ).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("demande spéciale : ouvre la demande, sans charger de réservation", async () => {
    const deps = makeDeps([recipient(1)])
    await notifyPushEvent({ kind: "custom_request", companyId: 1, requestId: 7 }, deps)
    expect(deps.loadBookingSlot).not.toHaveBeenCalled()
    expect(vi.mocked(deps.send).mock.calls[0][1]).toMatchObject({ title: "Nouvelle demande spéciale", url: "/admin/demandes/7" })
  })
})

describe("textes et adresses", () => {
  it("annulation par le client", () => {
    expect(buildPushMessage({ kind: "booking_cancelled", companyId: 1, bookingId: 5 }, { date: "2026-01-09", startTime: "08:05:00" })).toEqual({
      title: "Rendez-vous annulé par le client",
      body: "Le 9 janvier à 08:05",
      url: "/admin/clients/reservation/5",
      tag: "booking-5",
    })
    expect(formatAppointment("pas-une-date", "10:00")).toBe("")
  })

  it("adresses d'envoi : https des services connus uniquement", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://web.push.apple.com/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
    ])
      expect(isAllowedPushEndpoint(ok)).toBe(true)
    for (const ko of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.fr/x",
      "https://evilfcm.googleapis.com.attacker.io/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://localhost/x",
      "https://10.0.0.1/x",
      "javascript:alert(1)",
      42,
    ])
      expect(isAllowedPushEndpoint(ko)).toBe(false)
  })

  it("abonnement du navigateur : clés vérifiées", () => {
    const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url")
    const auth = Buffer.alloc(16, 2).toString("base64url")
    const endpoint = "https://fcm.googleapis.com/fcm/send/x"
    expect(parseSubscriptionInput({ endpoint, keys: { p256dh, auth } })).toEqual({ endpoint, p256dh, auth })
    expect(parseSubscriptionInput({ endpoint: "https://evil.fr/x", keys: { p256dh, auth } })).toBeNull()
    expect(parseSubscriptionInput({ endpoint, keys: { p256dh: auth, auth } })).toBeNull()
    expect(parseSubscriptionInput({ endpoint, keys: { p256dh, auth: p256dh } })).toBeNull()
    expect(parseSubscriptionInput(null)).toBeNull()
  })
})
