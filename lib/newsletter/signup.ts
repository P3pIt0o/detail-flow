import type { ImportedContact } from "./csv"
import { normalizeEmail } from "./token"

/** L174 — validation pure de l'inscription publique au Ticket (testée sans base). */
export type SignupError = "email" | "accord"
export const SIGNUP_COUNTRIES = ["FR", "BE", "CH", "LU", "AUTRE"] as const

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : ""
}

export function parseTicketSignup(input: {
  email: unknown
  firstName: unknown
  country: unknown
  consent: unknown
  trap?: unknown
}): { ok: true; contact: ImportedContact | null } | { ok: false; error: SignupError } {
  // Champ piège rempli = robot : on répond « c'est noté » sans rien enregistrer.
  if (str(input.trap)) return { ok: true, contact: null }
  const email = normalizeEmail(str(input.email))
  if (!EMAIL_RX.test(email) || email.length > 254) return { ok: false, error: "email" }
  if (str(input.consent) !== "oui") return { ok: false, error: "accord" }
  const first = str(input.firstName).slice(0, 40)
  const c = str(input.country).toUpperCase()
  const country = (SIGNUP_COUNTRIES as readonly string[]).includes(c) && c !== "AUTRE" ? c : null
  return {
    ok: true,
    contact: { email, firstName: first || null, company: null, country, consent: true, source: "inscription detailflow.fr/ticket" },
  }
}
