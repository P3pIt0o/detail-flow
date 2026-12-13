import { describe, expect, it, vi } from "vitest"

/** L178 — l'action publique n'envoie rien et n'inscrit personne au-delà de la limite de débit. */
const m = vi.hoisted(() => ({ limited: true, send: vi.fn(async () => {}), inscrire: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(url)
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/auth", () => ({ auth: { api: { signInMagicLink: m.send } } }))
vi.mock("@/lib/newsletter/store", () => ({ importNewsletterContacts: m.inscrire }))
vi.mock("@/lib/formation/rate-limit", () => ({ isFormationLinkRateLimited: async () => m.limited }))
vi.mock("@/lib/formation/session", () => ({ getFormationUser: async () => null }))
vi.mock("@/lib/formation/store", () => ({}))
vi.mock("@/lib/formation/flow-import", () => ({}))
vi.mock("@/lib/admin", () => ({}))

import { requestFormationLink } from "@/app/marketing/formation/actions"

const demande = () => {
  const f = new FormData()
  f.set("email", "lea@exemple.test")
  f.set("prenom", "Léa")
  f.set("ticket", "on")
  return requestFormationLink(f)
}

describe("L178 — demande de lien de connexion", () => {
  it("limitée : même réponse, aucun envoi ni inscription", async () => {
    await expect(demande()).rejects.toThrow("/formation/connexion?envoye=1")
    expect(m.send).not.toHaveBeenCalled()
    expect(m.inscrire).not.toHaveBeenCalled()
  })
  it("sous la limite : le lien part", async () => {
    m.limited = false
    await expect(demande()).rejects.toThrow("/formation/connexion?envoye=1")
    expect(m.send).toHaveBeenCalledTimes(1)
  })
})
