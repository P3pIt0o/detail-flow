import { beforeEach, describe, expect, it, vi } from "vitest"

/** L178 — connexion (socle L175) : pas d'envoi de lien au-delà de la limite, pas d'inscription sans issue. */
const state = vi.hoisted(() => ({ count: 1, hasPassword: false, sent: [] as Array<{ to: string }> }))
vi.mock("@/lib/db", () => ({
  db: {},
  pool: {
    connect: async () => ({}),
    query: async (text: string) => ({
      rows: text.includes("count(*)") ? [{ n: state.count }] : text.includes("FROM account") && state.hasPassword ? [{}] : [],
    }),
  },
}))
vi.mock("@/lib/booking/queries", () => ({ getSettings: async () => null }))
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string }) => {
    state.sent.push(m)
    return { ok: true }
  },
}))

import { auth, authOptions, MAGIC_LINK_LIMITS } from "@/lib/auth"

const envoyer = () =>
  authOptions.plugins[0].options.sendMagicLink({
    email: "tiers@exemple.test",
    url: "https://www.detailflow.fr/api/auth/magic-link/verify?token=abc&callbackURL=%2Fformation",
    token: "abc",
  })
const inscription = () =>
  authOptions.emailAndPassword.onExistingUserSignUp(
    { user: { id: "u1", email: "lea@exemple.test" } as never },
    new Request("https://www.detailflow.fr/api/auth/sign-up/email"),
  )

beforeEach(() => {
  Object.assign(state, { count: 1, hasPassword: false, sent: [] })
  vi.restoreAllMocks()
})

describe("L178 — connexion", () => {
  it("au-delà de la limite : aucun envoi", async () => {
    state.count = MAGIC_LINK_LIMITS.email.max + 1
    await envoyer()
    expect(state.sent).toEqual([])
  })
  it("sous la limite : le lien part", async () => {
    await envoyer()
    expect(state.sent.map((m) => m.to)).toEqual(["tiers@exemple.test"])
  })
  it("inscription avec un compte sans mot de passe : demande l'e-mail de mot de passe", async () => {
    const reset = vi.spyOn(auth.api, "requestPasswordReset").mockResolvedValue({} as never)
    await inscription()
    expect(reset).toHaveBeenCalledWith(
      expect.objectContaining({ body: { email: "lea@exemple.test", redirectTo: "/admin/reinitialiser" } }),
    )
  })
  it("compte qui a déjà un mot de passe : aucun e-mail", async () => {
    state.hasPassword = true
    const reset = vi.spyOn(auth.api, "requestPasswordReset").mockResolvedValue({} as never)
    await inscription()
    expect(reset).not.toHaveBeenCalled()
  })
})
