import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** L175 — un test par point MAJEUR de la relecture @5a304a8b. Base et envois simulés. */
const h = vi.hoisted(() => ({
  sent: [] as Array<{ to: string; html: string }>,
  inserted: [] as Array<Record<string, unknown>>,
  dbDown: false,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            if (h.dbDown) throw new Error("base indisponible")
            h.inserted.push(v)
            return [v]
          },
        }),
      }),
    }),
  },
  pool: { query: async () => ({ rows: [] }) },
}))
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; html: string }) => {
    h.sent.push(m)
    return { ok: true }
  },
}))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))

import { POST } from "@/app/marketing/formation/ticket/route"
import { sendMagicLinkEmail, sendResetPasswordEmail } from "@/lib/auth"
import { signTicketChoice } from "@/lib/formation/store"

const read = (p: string) => readFileSync(p, "utf8")
const hrefs = () => [...h.sent[0].html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"))

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test-assez-long-pour-better-auth-123")
  vi.stubEnv("BETTER_AUTH_URL", "")
  vi.stubEnv("VERCEL_ENV", "")
  h.sent = []
  h.inserted = []
  h.dbDown = false
})
afterEach(() => vi.unstubAllEnvs())

describe("L175 — lien de création de mot de passe sans BETTER_AUTH_URL", () => {
  it("l'appel direct de Better Auth donne un lien complet, en https, dans l'e-mail", async () => {
    const { betterAuth } = await vi.importActual<typeof import("better-auth")>("better-auth")
    const { memoryAdapter } = await import("better-auth/adapters/memory")
    const now = new Date()
    const instance = betterAuth({
      secret: "secret-de-test-assez-long-pour-better-auth-123",
      database: memoryAdapter({
        user: [{ id: "u1", email: "x@exemple.fr", name: "Léa", emailVerified: false, createdAt: now, updatedAt: now }],
        session: [],
        account: [],
        verification: [],
      }),
      logger: { disabled: true },
      emailAndPassword: { enabled: true, sendResetPassword: sendResetPasswordEmail },
    })
    await instance.api.requestPasswordReset({ body: { email: "x@exemple.fr", redirectTo: "/admin/reinitialiser" } })
    await vi.waitFor(() => expect(h.sent).toHaveLength(1))
    const link = hrefs().find((u) => u.includes("reset-password/"))!
    expect(link).toMatch(/^https:\/\/www\.detailflow\.fr\/api\/auth\/reset-password\//)
  })
  it("un lien déjà complet n'est pas modifié", async () => {
    await sendResetPasswordEmail({ user: { email: "x@exemple.fr" }, url: "https://detailflow.fr/api/auth/reset-password/abc" })
    expect(hrefs()).toContain("https://detailflow.fr/api/auth/reset-password/abc")
  })
})

describe("L175 — confirmation du Ticket indépendante du lien de connexion", () => {
  const arrive = async (t: string) =>
    (await POST(new Request("https://www.detailflow.fr/formation/ticket", { method: "POST", body: new URLSearchParams({ t }) }))).headers.get("location")

  it("le bouton de confirmation ne porte pas le jeton de connexion à usage unique", async () => {
    const callback = "/formation/ticket?t=jeton"
    const url = `https://detailflow.fr/api/auth/magic-link/verify?token=abc&callbackURL=${encodeURIComponent(callback)}`
    await sendMagicLinkEmail({ email: "x@exemple.fr", url })
    expect(hrefs()).toContain(`https://detailflow.fr${callback}`)
    expect(hrefs().filter((u) => u.includes("token=abc")).every((u) => !u.includes("ticket"))).toBe(true)
  })
  it("sans session (jeton de connexion déjà consommé, autre navigateur) : inscrit et confirmé à l'écran", async () => {
    const token = signTicketChoice("X@exemple.fr", "FR", Date.now(), undefined, "Léo")!
    expect(await arrive(token)).toBe("/formation?ticket=confirme")
    expect(h.inserted).toEqual([expect.objectContaining({ email: "x@exemple.fr", firstName: "Léo", country: "FR", consent: true })])
  })
  it("lien falsifié ou périmé : rien n'est inscrit et c'est dit", async () => {
    const token = signTicketChoice("x@exemple.fr", "FR")!
    const [body, signature] = token.split(".")
    const forged = Buffer.from(JSON.stringify({ m: "autre@exemple.fr", p: "FR", e: Date.now() + 1000 })).toString("base64url")
    for (const bad of [`${token}x`, `${forged}.${signature}`, body, signTicketChoice("x@exemple.fr", "FR", 0)!]) {
      expect(await arrive(bad), bad).toBe("/formation?ticket=expire")
    }
    expect(h.inserted).toEqual([])
  })
  it("base indisponible : aucune fausse confirmation", async () => {
    h.dbDown = true
    expect(await arrive(signTicketChoice("x@exemple.fr", "FR")!)).toBe("/formation?ticket=erreur")
  })
  it("l'accueil affiche le résultat", () => {
    const home = read("app/marketing/formation/page.tsx")
    expect(home).toContain("Inscription au Ticket confirmée.")
    expect(home).toMatch(/role="status"/)
  })
})

describe("L175 — accueil public : seuls les parcours prêts sont annoncés", () => {
  it("deux parcours prêts, deux autres bientôt", () => {
    const home = read("app/marketing/formation/page.tsx")
    expect(home).not.toContain("Quatre parcours,")
    expect(home.match(/Deux parcours prêts \(Démarrer et Lancer\), deux autres bientôt/g)).toHaveLength(2)
  })
})
