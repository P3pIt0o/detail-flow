import { beforeEach, describe, expect, it, vi } from "vitest"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"

/** L172 — lien de connexion : vrai flux Better Auth, base en mémoire, e-mail simulé. */
const sendEmail = vi.hoisted(() => vi.fn())
const partner = vi.hoisted(() => ({ find: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/send", () => ({ sendEmail }))
vi.mock("@/lib/booking/queries", () => ({ getSettings: async () => null }))
vi.mock("@/lib/shop/partner", () => ({
  findPartnerByEmail: partner.find,
  markLinkFailed: vi.fn(),
}))

import { authOptions } from "@/lib/auth"
import { markLinkFailed } from "@/lib/shop/partner"

const BASE = "http://localhost:3000"
const EMAIL = "marque@example.fr"

function makeAuth() {
  const db: Record<string, Record<string, unknown>[]> = { user: [], session: [], account: [], verification: [] }
  db.user.push({ id: "u1", email: EMAIL, name: "Camille", emailVerified: false, createdAt: new Date(), updatedAt: new Date() })
  return { auth: betterAuth({ ...authOptions, baseURL: BASE, database: memoryAdapter(db) }), db }
}
type Auth = ReturnType<typeof makeAuth>["auth"]

async function ask(auth: Auth, email: string) {
  const res = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email, callbackURL: "/partenaire", errorCallbackURL: "/partenaire" }),
    }),
  )
  return { status: res.status, body: await res.text() }
}

const link = () => sendEmail.mock.calls.at(-1)![0].html.match(/href="([^"]+magic-link[^"]+)"/)[1].replace(/&amp;/g, "&")

beforeEach(() => {
  vi.clearAllMocks()
  sendEmail.mockResolvedValue({ ok: true, id: "simulé" })
  partner.find.mockImplementation(async (email: string) =>
    email === EMAIL ? { partnerName: "Marque A", name: "Camille" } : null,
  )
})

describe("L172 — lien de connexion", () => {
  it("adresse sans accès : même réponse, aucun e-mail, aucun compte créé", async () => {
    const { auth, db } = makeAuth()
    const known = await ask(auth, EMAIL)
    sendEmail.mockClear()
    const unknown = await ask(auth, "inconnu@example.fr")
    expect(unknown).toEqual(known)
    expect(sendEmail).not.toHaveBeenCalled()
    expect(db.user).toHaveLength(1)
  })

  it("lien à usage unique, valable 24 h, jeton haché, qui ouvre une session", async () => {
    const { auth, db } = makeAuth()
    await ask(auth, EMAIL)
    expect(sendEmail.mock.calls[0][0].to).toBe(EMAIL)
    const url = link()
    const token = new URL(url).searchParams.get("token")!
    expect(db.verification[0].identifier).not.toBe(token)
    const ttl = (db.verification[0].expiresAt as Date).getTime() - Date.now()
    expect(ttl).toBeGreaterThan(23 * 3600_000)
    expect(ttl).toBeLessThanOrEqual(24 * 3600_000)

    const first = await auth.handler(new Request(url))
    expect(first.headers.get("location")).toBe(`${BASE}/partenaire`)
    expect(first.headers.get("set-cookie")).toContain("session_token")
    expect(db.user[0].emailVerified).toBe(true)

    const again = await auth.handler(new Request(url))
    expect(again.headers.get("location")).toContain("/partenaire?error=INVALID_TOKEN")
    expect(again.headers.get("set-cookie") ?? "").not.toContain("session_token=ey")
    expect(db.session).toHaveLength(1)
  })

  it("le premier lien révoque un mot de passe posé avant par un tiers", async () => {
    const { auth, db } = makeAuth()
    db.account.push({ id: "c1", userId: "u1", accountId: "u1", providerId: "credential", password: "x" })
    await ask(auth, EMAIL)
    await auth.handler(new Request(link()))
    expect(db.account).toEqual([])
  })

  it("envoi en échec : réponse identique, échec mémorisé pour le super-admin", async () => {
    const { auth } = makeAuth()
    sendEmail.mockRejectedValue(new Error("Resend en panne"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await ask(auth, EMAIL)).status).toBe(200)
    expect(markLinkFailed).toHaveBeenCalledWith(EMAIL)
    spy.mockRestore()
  })
})
