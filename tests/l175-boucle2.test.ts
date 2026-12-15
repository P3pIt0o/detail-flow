import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"

/** L175 — relecture @1c2d0066 : adresse du lien de connexion figée, saisies gardées en quittant un outil. */
const h = vi.hoisted(() => ({ sent: [] as Array<{ html: string }> }))

vi.mock("@/lib/db", () => ({ db: {}, pool: { query: async () => ({ rows: [{ n: 1 }] }) } }))
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { html: string }) => {
    h.sent.push(m)
    return { ok: true }
  },
}))
vi.mock("@/app/marketing/formation/actions", () => ({ saveAnswerAction: vi.fn(), toggleCheckAction: vi.fn() }))

import { createPendingSave } from "@/components/formation/save-on-leave"
import { authOptions } from "@/lib/auth"

const read = (p: string) => readFileSync(p, "utf8")

describe("L175 — le lien de connexion ne suit jamais l'hôte de la requête", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("route publique appelée depuis un domaine étranger, sans BETTER_AUTH_URL : lien vers le site", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "")
    vi.stubEnv("VERCEL_ENV", "")
    h.sent = []
    const { betterAuth } = await vi.importActual<typeof import("better-auth")>("better-auth")
    const { memoryAdapter } = await import("better-auth/adapters/memory")
    const auth = betterAuth({
      secret: "secret-de-test-assez-long-pour-better-auth-123",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      logger: { disabled: true },
      plugins: authOptions.plugins,
    })
    const res = await auth.handler(
      new Request("https://domaine-du-pro.example/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://domaine-du-pro.example" },
        body: JSON.stringify({ email: "x@exemple.fr", callbackURL: "/formation" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0].html).not.toContain("domaine-du-pro.example")
    expect(h.sent[0].html).toContain("https://www.detailflow.fr/api/auth/magic-link/verify?token=")
  })
})

describe("L175 — une saisie n'est pas perdue en passant à l'étape suivante", () => {
  it("garde en quittant ce qui est saisi et valide, une seule fois", async () => {
    const save = vi.fn(async () => true)
    const p = createPendingSave(save)
    p.set(null)
    await p.flush()
    expect(save).not.toHaveBeenCalled()
    p.set({ zoneKm: 10, fraisCents: 1500 })
    await p.flush()
    await p.flush()
    expect(save.mock.calls).toEqual([[{ zoneKm: 10, fraisCents: 1500 }]])
  })
  it("déjà gardé par le bouton : rien n'est renvoyé ; un échec sera retenté", async () => {
    const save = vi.fn(async () => false)
    const p = createPendingSave(save)
    p.set("ma liste")
    p.markSaved("ma liste")
    await p.flush()
    expect(save).not.toHaveBeenCalled()
    p.set("ma liste complétée")
    await p.flush()
    await p.flush()
    expect(save).toHaveBeenCalledTimes(2)
  })
  it("les calculateurs, les textes et les formules l'utilisent", () => {
    expect(read("components/formation/calculators.tsx").match(/useSaveOnLeave\(/g)).toHaveLength(3)
    expect(read("components/formation/answer-form.tsx").match(/useSaveOnLeave\(/g)).toHaveLength(2)
  })
})
