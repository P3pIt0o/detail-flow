import { beforeEach, describe, expect, it, vi } from "vitest"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"

/** L172 — lien de connexion : vrai flux Better Auth, base en mémoire, e-mail simulé. */
const sendEmail = vi.hoisted(() => vi.fn())
const partner = vi.hoisted(() => ({ find: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/send", () => ({ sendEmail }))
// L175 : limite d'envoi comptée en base (simulée comme dans les tests L175, toujours autorisée).
const limit = vi.hoisted(() => ({ n: 1 }))
vi.mock("@/lib/db", () => ({ db: {}, pool: { query: async () => ({ rows: [{ n: limit.n }] }) } }))
// `lib/auth` construit aussi `auth` sur le pool : on ne l'initialise pas, seuls les tests ci-dessous créent un vrai flux.
vi.mock("better-auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("better-auth")>()
  return { ...real, betterAuth: (o: { database: unknown }) => (typeof o.database === "function" ? real.betterAuth(o as never) : { api: {} }) }
})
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

async function ask(auth: Auth, email: string, callback = "/partenaire") {
  const res = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email, callbackURL: callback, errorCallbackURL: callback }),
    }),
  )
  return { status: res.status, body: await res.text() }
}

const link = () => sendEmail.mock.calls.at(-1)![0].html.match(/href="([^"]+magic-link[^"]+)"/)[1].replace(/&amp;/g, "&")

beforeEach(() => {
  vi.clearAllMocks()
  limit.n = 1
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

  it("lien à usage unique, valable 15 minutes, jeton haché, qui ouvre une session", async () => {
    const { auth, db } = makeAuth()
    await ask(auth, EMAIL)
    expect(sendEmail.mock.calls[0][0].to).toBe(EMAIL)
    const url = link()
    const token = new URL(url).searchParams.get("token")!
    expect(db.verification[0].identifier).not.toBe(token)
    const ttl = (db.verification[0].expiresAt as Date).getTime() - Date.now()
    expect(ttl).toBeGreaterThan(14 * 60_000)
    expect(ttl).toBeLessThanOrEqual(15 * 60_000)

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

  it("limite d'envoi atteinte : aucun e-mail, invitation signalée comme non envoyée (partenaire seulement)", async () => {
    const { auth } = makeAuth()
    limit.n = 99
    expect((await ask(auth, EMAIL)).status).toBe(200)
    expect(sendEmail).not.toHaveBeenCalled()
    expect(markLinkFailed).toHaveBeenCalledWith(EMAIL)

    vi.mocked(markLinkFailed).mockClear()
    await ask(auth, EMAIL, "/formation")
    expect(markLinkFailed).not.toHaveBeenCalled()
  })

  it("aiguillage : /formation n'envoie jamais l'e-mail partenaire, /partenaire jamais celui de la formation", async () => {
    const { auth } = makeAuth()
    await ask(auth, EMAIL, "/formation")
    expect(partner.find).not.toHaveBeenCalled()
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0][0].html).not.toContain("Marque A")

    sendEmail.mockClear()
    await ask(auth, EMAIL, "/partenaire")
    expect(partner.find).toHaveBeenCalledWith(EMAIL)
    expect(sendEmail.mock.calls[0][0].html).toContain("Marque A")

    // la vitrine publique /partenaires n'est pas l'espace partenaire
    partner.find.mockClear()
    await ask(auth, EMAIL, "/partenaires")
    expect(partner.find).not.toHaveBeenCalled()
  })
})
