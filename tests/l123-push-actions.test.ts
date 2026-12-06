import { beforeEach, describe, expect, it, vi } from "vitest"

/** L123 — actions « Mes notifications » : entreprise de la session, super-admin non membre refusé. */

const h = vi.hoisted(() => ({
  ctx: { tenant: { id: 1 }, user: { id: "ua" }, isSuperAdmin: false },
  members: new Set<string>(["1|ua", "2|ub"]),
  vapid: true as boolean,
}))

vi.mock("@/lib/admin", () => ({ requireCompanyMember: vi.fn(async () => h.ctx) }))
vi.mock("@/lib/push/web-push", () => ({
  getVapidConfig: () => (h.vapid ? { publicKey: "pk", privateKey: "sk", subject: "mailto:a@b.fr" } : null),
}))
vi.mock("@/lib/push/store", () => ({
  isCompanyMember: vi.fn(async (c: number, u: string) => h.members.has(`${c}|${u}`)),
  isMissingPushTable: (e: { code?: string }) => e?.code === "42P01",
  saveSubscription: vi.fn(async () => {}),
  getSubscription: vi.fn(async () => ({ disabledTypes: ["custom_request"] })),
  updateSubscriptionTypes: vi.fn(async () => true),
  deleteSubscription: vi.fn(async () => true),
}))

import * as store from "@/lib/push/store"
import {
  getDeviceStateAction,
  subscribeDeviceAction,
  unsubscribeDeviceAction,
  updateDeviceTypesAction,
} from "@/app/admin/(dashboard)/parametres/push-actions"

const endpoint = "https://fcm.googleapis.com/fcm/send/x"
const subscription = {
  endpoint,
  keys: {
    p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"),
    auth: Buffer.alloc(16, 2).toString("base64url"),
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  h.ctx = { tenant: { id: 1 }, user: { id: "ua" }, isSuperAdmin: false }
  h.vapid = true
})

describe("subscribeDeviceAction", () => {
  it("enregistre pour l'entreprise et l'utilisateur de la session (aucun companyId du navigateur)", async () => {
    const res = await subscribeDeviceAction({
      subscription: { ...subscription, companyId: 2 },
      disabledTypes: ["payment_received", "bidon"],
      companyId: 2,
    } as never)
    expect(res).toEqual({ ok: true, subscribed: true, disabledTypes: ["payment_received"] })
    expect(store.saveSubscription).toHaveBeenCalledWith({
      companyId: 1,
      userId: "ua",
      sub: { endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      disabledTypes: ["payment_received"],
    })
  })

  it("super-admin en assistance (non membre) refusé", async () => {
    h.ctx = { tenant: { id: 1 }, user: { id: "admin-df" }, isSuperAdmin: true }
    const res = await subscribeDeviceAction({ subscription })
    expect(res).toEqual({ ok: false, error: "Réservé aux membres de l'entreprise." })
    expect(store.saveSubscription).not.toHaveBeenCalled()
    expect((await updateDeviceTypesAction({ endpoint, disabledTypes: [] })).ok).toBe(false)
    expect(store.updateSubscriptionTypes).not.toHaveBeenCalled()
  })

  it("adresse hors liste refusée", async () => {
    const res = await subscribeDeviceAction({ subscription: { ...subscription, endpoint: "https://evil.example/x" } })
    expect(res.ok).toBe(false)
    expect(store.saveSubscription).not.toHaveBeenCalled()
  })

  it("sans clés VAPID ou sans migration : message clair, rien ne casse", async () => {
    h.vapid = false
    expect(await subscribeDeviceAction({ subscription })).toEqual({ ok: false, error: "Les notifications ne sont pas encore disponibles." })
    h.vapid = true
    vi.mocked(store.saveSubscription).mockRejectedValueOnce(Object.assign(new Error("absent"), { code: "42P01" }))
    expect(await subscribeDeviceAction({ subscription })).toEqual({ ok: false, error: "Les notifications ne sont pas encore disponibles." })
  })
})

describe("lecture, réglage, désabonnement", () => {
  it("toujours limités à l'entreprise et à l'utilisateur de la session", async () => {
    h.ctx = { tenant: { id: 2 }, user: { id: "ub" }, isSuperAdmin: false }
    expect(await getDeviceStateAction({ endpoint })).toEqual({ ok: true, subscribed: true, disabledTypes: ["custom_request"] })
    expect(store.getSubscription).toHaveBeenCalledWith({ companyId: 2, userId: "ub", endpoint })
    await updateDeviceTypesAction({ endpoint, disabledTypes: ["booking_cancelled"] })
    expect(store.updateSubscriptionTypes).toHaveBeenCalledWith({ companyId: 2, userId: "ub", endpoint, disabledTypes: ["booking_cancelled"] })
    await unsubscribeDeviceAction({ endpoint })
    expect(store.deleteSubscription).toHaveBeenCalledWith({ companyId: 2, userId: "ub", endpoint })
  })

  it("réglage d'un appareil non abonné : refusé", async () => {
    vi.mocked(store.updateSubscriptionTypes).mockResolvedValueOnce(false)
    expect((await updateDeviceTypesAction({ endpoint, disabledTypes: [] })).ok).toBe(false)
  })

  it("adresse invalide : aucune requête", async () => {
    expect(await getDeviceStateAction({ endpoint: "file:///etc/passwd" })).toEqual({ ok: true, subscribed: false, disabledTypes: [] })
    expect(await unsubscribeDeviceAction({ endpoint: 3 })).toEqual({ ok: true, subscribed: false, disabledTypes: [] })
    expect(store.getSubscription).not.toHaveBeenCalled()
    expect(store.deleteSubscription).not.toHaveBeenCalled()
  })
})
