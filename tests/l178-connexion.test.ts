import { describe, expect, it, vi } from "vitest"

/** L178 — connexion : pas d'envoi de lien hors limite de débit, pas d'inscription sans issue. */
const sent = vi.hoisted(() => [] as Array<{ to: string; html: string }>)
vi.mock("@/lib/db", () => ({ pool: { connect: async () => ({}), query: async () => ({ rows: [] }) }, db: {} }))
vi.mock("@/lib/booking/queries", () => ({ getSettings: async () => null }))
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; html: string }) => {
    sent.push(m)
    return { ok: true }
  },
}))

import { auth, authOptions } from "@/lib/auth"

describe("L178 — connexion", () => {
  it("la route HTTP du lien de connexion est fermée (seule l'action limitée en débit l'envoie)", async () => {
    const res = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "tiers@exemple.test" }),
      }),
    )
    expect(res.status).toBe(404)
    expect(sent).toEqual([])
  })
  it("inscription avec une adresse déjà connue : e-mail pour définir son mot de passe", async () => {
    await authOptions.emailAndPassword.onExistingUserSignUp(
      { user: { email: "lea@exemple.test", name: "Léa" } },
      new Request("https://www.detailflow.fr/api/auth/sign-up/email"),
    )
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe("lea@exemple.test")
    expect(sent[0].html).toContain("/admin/mot-de-passe-oublie")
  })
})
