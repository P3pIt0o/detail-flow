import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L175 — un test par point de la seconde relecture. La base est simulée : on observe ce qui lui est demandé. */
const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; name: string },
  inserted: [] as Array<Record<string, unknown>>,
  updates: 0,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            state.inserted.push(v)
            return [v]
          },
        }),
        onConflictDoUpdate: async () => {
          state.updates++
        },
      }),
    }),
  },
  pool: { query: async () => ({ rows: [] }) },
}))
vi.mock("@/lib/formation/session", () => ({ getFormationUser: async () => state.user }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))

import { POST } from "@/app/marketing/formation/ticket/route"
import { buildDossier, parseFormationSignup } from "@/lib/formation/progress"
import { readTicketChoice, signTicketChoice } from "@/lib/formation/store"

const read = (p: string) => readFileSync(p, "utf8")

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test")
  state.user = null
  state.inserted = []
  state.updates = 0
})

const arrive = async (t: string) =>
  (await POST(new Request("https://www.detailflow.fr/formation/ticket", { method: "POST", body: new URLSearchParams({ t }) }))).headers.get("location")

describe("L175 — Ticket : double confirmation, sans jamais écraser une fiche", () => {
  it("l'inscription par le formulaire n'abonne personne", () => {
    const actions = read("app/marketing/formation/actions.ts")
    expect(actions).not.toMatch(/importNewsletterContacts|subscribeFromFormation/)
    expect(actions).toMatch(/signTicketChoice/)
  })
  it("le pays choisi est gardé (sinon l'abonné ne reçoit rien)", () => {
    const r = parseFormationSignup({ email: "x@exemple.fr", firstName: "Léo", ticket: "oui", country: "FR" })
    expect(r.ok && !r.robot && r.ticket.ok && r.ticket.contact?.country).toBe("FR")
  })
  it("au clic, l'adresse du jeton est abonnée, sans mise à jour d'une fiche existante", async () => {
    const token = signTicketChoice("X@exemple.fr", "FR")!
    expect(token).not.toContain("exemple")
    expect(await arrive(token)).toBe("/formation?ticket=confirme")
    expect(state.inserted).toEqual([expect.objectContaining({ email: "x@exemple.fr", country: "FR", consent: true })])
    expect(state.updates).toBe(0)
  })
  it("l'adresse vient du jeton, jamais de la session ouverte", async () => {
    state.user = { id: "u2", email: "autre@exemple.fr", name: "B" }
    expect(await arrive(signTicketChoice("x@exemple.fr", "FR")!)).toBe("/formation?ticket=confirme")
    expect(state.inserted).toEqual([expect.objectContaining({ email: "x@exemple.fr" })])
  })
  it("jeton falsifié ou périmé : aucune inscription", async () => {
    const token = signTicketChoice("x@exemple.fr", "FR")!
    expect(await arrive(`${token}x`)).toBe("/formation?ticket=expire")
    expect(state.inserted).toEqual([])
    expect(readTicketChoice(signTicketChoice("x@exemple.fr", "FR", 0))).toBeNull()
  })
})

describe("L175 — écrans (seconde relecture)", () => {
  it("réponse négative : ligne du dossier non cochée même si l'étape est passée", () => {
    const d = buildDossier({ assurance: "non", "premier-client": "non" }, new Set(["obligations", "premiers-clients"]))
    expect(d.find((l) => l.id === "assurance")!.done).toBe(false)
    expect(d.find((l) => l.id === "client")!.done).toBe(false)
  })
  it("texte de 16 px sur téléphone, barre animée coupée si mouvement réduit", () => {
    expect(read("app/globals.css")).toMatch(/max-width: 1023px\) \{ \.fm \.text-xs/)
    // L179 : l'animation vit dans motion.css, sous `no-preference` seulement (détail dans l179-animations).
    const motion = read("components/formation/motion.css")
    expect(motion).toMatch(/@keyframes fm-fill/)
    expect(motion).toMatch(/prefers-reduced-motion: no-preference\) \{[\s\S]*> i \{ animation: fm-fill/)
  })
  it("« Continuer » fixé en bas sur l'accueil, liste des ressources et thème marine", () => {
    const home = read("app/marketing/formation/page.tsx")
    expect(home).toMatch(/fm-sticky-cta[^"]*lg:hidden/)
    for (const t of ["Tes outils", "Bibliothèque", "COMING_SOON"]) expect(home).toContain(t)
    expect(read("app/globals.css")).toMatch(/min-width: 1024px\) \{\n\s*\.fm \{ --fm-bg: #0b1220/)
  })
  it("un seul style principal : les « Garder » sont secondaires", () => {
    for (const p of ["components/formation/calculators.tsx", "components/formation/answer-form.tsx"]) {
      expect(read(p)).not.toMatch(/"fm-btn disabled/)
    }
  })
  it("phrase « réponses gardées » sous chaque outil", () => {
    for (const p of ["components/formation/calculators.tsx", "components/formation/answer-form.tsx"]) {
      expect(read(p)).toContain("Tes réponses sont gardées sur ton compte")
    }
  })
  it("aucune promesse de contenu que le Ticket n'envoie pas", () => {
    expect(read("app/marketing/formation/connexion/page.tsx")).not.toMatch(/code partenaire|astuce de terrain/)
  })
  it("compte DetailFlow sur le domaine public, ligne Flow sur l'étape", () => {
    expect(read("app/marketing/formation/page.tsx")).toContain("J&apos;ai déjà un compte DetailFlow")
    expect(read("app/marketing/formation/etape/[key]/page.tsx")).toMatch(/loadFlowProposal\(user\.id, ctx\.tenant\.id\)/)  })
})
