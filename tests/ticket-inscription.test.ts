import { describe, expect, it } from "vitest"
import { parseTicketSignup } from "@/lib/newsletter/signup"

describe("Inscription publique au Ticket", () => {
  const base = { email: " Jean@Exemple.FR ", firstName: "Jean", country: "fr", consent: "oui" }
  it("accord obligatoire", () => {
    expect(parseTicketSignup({ ...base, consent: null })).toEqual({ ok: false, error: "accord" })
  })
  it("e-mail invalide refusé", () => {
    expect(parseTicketSignup({ ...base, email: "pas-un-mail" })).toEqual({ ok: false, error: "email" })
  })
  it("contact enregistré avec accord, pays et source", () => {
    const r = parseTicketSignup(base)
    expect(r.ok && r.contact).toMatchObject({ email: "jean@exemple.fr", firstName: "Jean", country: "FR", consent: true })
  })
  it("pays inconnu → null ; champ piège → rien enregistré", () => {
    const r = parseTicketSignup({ ...base, country: "AUTRE" })
    expect(r.ok && r.contact && r.contact.country).toBeNull()
    expect(parseTicketSignup({ ...base, trap: "x" })).toEqual({ ok: true, contact: null })
  })
})
