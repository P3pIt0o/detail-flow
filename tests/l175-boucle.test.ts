import { readFileSync } from "node:fs"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { magicLink } from "better-auth/plugins/magic-link"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {}, pool: {} }))
vi.mock("@/lib/auth", () => ({ auth: {} }))

import { computeTravelFee } from "@/lib/formation/calculators"
import { buildFlowProposal } from "@/lib/formation/flow-import"
import { requestMagicLink } from "@/lib/formation/session"

const read = (p: string) => readFileSync(p, "utf8")

describe("L175 — Flow ne dit rien à qui n'a rien commencé", () => {
  it("sans réponse ni étape faite : aucune ligne", () => {
    expect(buildFlowProposal({}, new Set())).toBeNull()
  })
  it("une étape faite suffit à proposer la reprise", () => {
    expect(buildFlowProposal({}, new Set(["statut"]))!.resume!.n).toBe(2)
  })
})

describe("L175 — kilomètres facturés lisibles", () => {
  it("12,3 km avec 10 km offerts : 14,6 km, sans décimales parasites", () => {
    const r = computeTravelFee({ distanceKm: 12.3, costPerKmCents: 50, freeKm: 10, travelMinutes: 0, hourlyRateCents: 4_000 })!
    expect(r.billedKm).toBe(14.6)
    expect(r.kmCents).toBe(730)
  })
  it("affichés avec une virgule", () => {
    expect(read("components/formation/calculators.tsx")).toContain('String(r.billedKm).replace(".", ",")')
  })
})

describe("L175 — accueil sur téléphone", () => {
  it("le dossier d'entreprise vient juste après la prochaine étape, à droite sur ordinateur", () => {
    const home = read("app/marketing/formation/page.tsx")
    const at = (s: string) => home.indexOf(s)
    expect(at('aria-labelledby="next-title"')).toBeLessThan(at('aria-labelledby="dossier-title"'))
    expect(at('aria-labelledby="dossier-title"')).toBeLessThan(at('aria-labelledby="parcours-title"'))
    expect(home).toMatch(/<aside className="[^"]*lg:col-start-2 lg:row-start-1 lg:row-span-3/)
  })
})

describe("L175 — lien de connexion sans BETTER_AUTH_URL", () => {
  const body = { email: "x@exemple.fr", name: "Léa", callbackURL: "/formation" }
  afterEach(() => vi.unstubAllEnvs())

  function realAuth(sent: string[]) {
    return betterAuth({
      secret: "secret-de-test-assez-long-pour-better-auth-123",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      logger: { disabled: true },
      plugins: [magicLink({ sendMagicLink: async ({ url }) => void sent.push(url) })],
    })
  }

  it("le lien part quand même, avec l'adresse de repli du site", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "")
    vi.stubEnv("VERCEL_ENV", "")
    const sent: string[] = []
    await requestMagicLink(body, new Headers({ host: "pirate.example" }), realAuth(sent))
    expect(sent).toHaveLength(1)
    // Jamais l'en-tête « host » du visiteur : le lien ne peut pas pointer ailleurs.
    expect(new URL(sent[0]).origin).toBe("https://www.detailflow.fr")
  })
  it("un refus est signalé par une erreur (journalisée par l'action)", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "")
    const refused = { api: { signInMagicLink: async () => null }, handler: async () => new Response(null, { status: 429 }) }
    await expect(requestMagicLink(body, new Headers(), refused)).rejects.toThrow("429")
    expect(read("app/marketing/formation/actions.ts")).toMatch(/catch \(e\) \{[^}]*console\.error\("\[formation\]/)
  })
  it("la variable est documentée", () => {
    expect(read(".env.example")).toMatch(/^BETTER_AUTH_URL=/m)
  })
})
