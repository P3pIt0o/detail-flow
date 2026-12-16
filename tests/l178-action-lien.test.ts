import { describe, expect, it, vi } from "vitest"

/** L178 — l'action publique répond toujours pareil et n'inscrit personne à la newsletter. */
const m = vi.hoisted(() => ({ request: vi.fn(async (_body: unknown) => {}), inscrire: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(url)
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/newsletter/store", () => ({ importNewsletterContacts: m.inscrire }))
vi.mock("@/lib/formation/session", () => ({ getFormationUser: async () => null, requestMagicLink: m.request }))
vi.mock("@/lib/formation/store", () => ({ signTicketChoice: () => "jeton" }))
vi.mock("@/lib/formation/flow-import", () => ({}))
vi.mock("@/lib/admin", () => ({}))

import { requestFormationLink } from "@/app/marketing/formation/actions"

const demande = () => {
  const f = new FormData()
  f.set("email", "lea@exemple.test")
  f.set("prenom", "Léa")
  f.set("ticket", "oui")
  f.set("pays", "FR")
  return requestFormationLink(f)
}

describe("L178 — demande de lien de connexion", () => {
  it("case « Ticket » : le choix part dans le lien, personne n'est inscrit", async () => {
    await expect(demande()).rejects.toThrow("/formation/connexion?envoye=1")
    expect(m.request).toHaveBeenCalledTimes(1)
    expect(m.request.mock.calls[0][0]).toMatchObject({ callbackURL: "/formation/ticket?t=jeton" })
    expect(m.inscrire).not.toHaveBeenCalled()
  })
  it("envoi refusé : même réponse, aucune inscription", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    m.request.mockRejectedValueOnce(new Error("Demande de lien refusée (429)"))
    await expect(demande()).rejects.toThrow("/formation/connexion?envoye=1")
    expect(m.inscrire).not.toHaveBeenCalled()
  })
})
