/**
 * L109 — Calcul des destinataires (fonctions pures, testées sans base).
 *
 * - Comptes : OWNER de toutes les entreprises (relation client), hors super-admins
 *   et e-mails non vérifiés. Un compte prime sur un prospect de même adresse.
 * - Prospects : bêta (hors « declined ») + imports CSV. France : envoi ; Suisse et
 *   autres pays : seulement avec accord ; pays inconnu : aucun envoi.
 * - Bloqués (désinscrit, rebond, plainte) : jamais, quelle que soit la source.
 */

import { normalizeEmail } from "./token"

export type BlockReason = "unsubscribed" | "bounced" | "complained"

export type AccountInput = { email: string; name: string | null; emailVerified: boolean; superAdmin: boolean; companyName?: string | null }
export type BetaLeadInput = { email: string; contactName: string | null; phone: string | null; status: string }
export type ImportedInput = {
  email: string
  firstName: string | null
  country: string | null
  consent: boolean
  source: string | null
}

export type Recipient = {
  email: string
  firstName: string | null
  kind: "account" | "prospect"
  /** Entreprise du compte (« Pour : … » du ticket). */
  companyName?: string | null
  /** Origine lisible du prospect (pied de l'e-mail). */
  source: string | null
}

export type AudienceStats = {
  accounts: number
  prospects: number
  swissWithoutConsent: number
  otherWithoutConsent: number
  unknownCountry: number
  unverified: number
  unsubscribed: number
  inError: number
}

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Prénom = premier mot du nom, s'il ressemble à un prénom ; sinon null (« Bonjour, »). */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? ""
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'-]{1,29}$/.test(first)) return null
  return first.charAt(0).toUpperCase() + first.slice(1)
}

/** Prénom tiré d'un nom complet de compte : seulement s'il y a au moins deux mots (« Detailing » seul → « Bonjour, »). */
export function firstNameOfFullName(name: string | null | undefined): string | null {
  return (name ?? "").trim().split(/\s+/).length >= 2 ? firstNameOf(name) : null
}

/** Pays deviné d'un prospect bêta (ni pays ni accord en base). Suisse testée en premier (plus protecteur). */
export function guessLeadCountry(email: string, phone: string | null | undefined): "CH" | "FR" | null {
  const p = (phone ?? "").replace(/[\s.\-()]/g, "")
  const e = normalizeEmail(email)
  if (p.startsWith("+41") || p.startsWith("0041") || e.endsWith(".ch")) return "CH"
  if (p.startsWith("+33") || p.startsWith("0033")) return "FR"
  // Indicatif d'un autre pays (+32, 0032…) : pays inconnu, même avec une adresse en .fr (prudence).
  if (p.startsWith("+") || p.startsWith("00")) return null
  // Un numéro national (06…) ne prouve rien : les numéros suisses 061, 062… commencent pareil. Seule une adresse en
  // .fr fait conclure à la France ; sinon pays inconnu, donc aucun envoi (prudence).
  if (e.endsWith(".fr")) return "FR"
  return null
}

export type ProspectVerdict = "send" | "swiss-no-consent" | "other-no-consent" | "unknown-country"

export function prospectVerdict(country: string | null, consent: boolean): ProspectVerdict {
  if (!country) return "unknown-country"
  if (country === "FR") return "send"
  if (consent) return "send"
  return country === "CH" ? "swiss-no-consent" : "other-no-consent"
}

export function buildAudience(input: {
  accounts: AccountInput[]
  betaLeads: BetaLeadInput[]
  imported: ImportedInput[]
  blocked: Map<string, BlockReason>
}): { recipients: Recipient[]; stats: AudienceStats } {
  const stats: AudienceStats = {
    accounts: 0,
    prospects: 0,
    swissWithoutConsent: 0,
    otherWithoutConsent: 0,
    unknownCountry: 0,
    unverified: 0,
    unsubscribed: 0,
    inError: 0,
  }
  const seen = new Set<string>()
  const recipients: Recipient[] = []
  const blockedCounted = new Set<string>()
  const isBlocked = (email: string): boolean => {
    const reason = input.blocked.get(email)
    if (!reason) return false
    if (!blockedCounted.has(email)) {
      blockedCounted.add(email)
      if (reason === "unsubscribed") stats.unsubscribed++
      else stats.inError++
    }
    return true
  }

  // 1. Comptes (prioritaires).
  for (const a of input.accounts) {
    const email = normalizeEmail(a.email)
    if (!EMAIL_RX.test(email) || seen.has(email)) continue
    if (a.superAdmin) {
      seen.add(email)
      continue
    }
    if (isBlocked(email)) {
      seen.add(email)
      continue
    }
    if (!a.emailVerified) {
      stats.unverified++
      seen.add(email)
      continue
    }
    seen.add(email)
    stats.accounts++
    recipients.push({ email, firstName: firstNameOfFullName(a.name), kind: "account", source: null, companyName: a.companyName ?? null })
  }

  // 2. Prospects : l'import prime sur le bêta pour le pays, l'accord et le prénom.
  const prospects = new Map<string, { firstName: string | null; country: string | null; consent: boolean; source: string }>()
  // Un prospect qui a refusé le reste, même s'il figure aussi dans un CSV.
  const declined = new Set(input.betaLeads.filter((l) => l.status === "declined").map((l) => normalizeEmail(l.email)))
  for (const l of input.betaLeads) {
    const email = normalizeEmail(l.email)
    if (!EMAIL_RX.test(email) || prospects.has(email)) continue
    prospects.set(email, {
      firstName: firstNameOf(l.contactName),
      country: guessLeadCountry(email, l.phone),
      consent: false,
      source: "demande d'accès bêta",
    })
  }
  for (const c of input.imported) {
    const email = normalizeEmail(c.email)
    if (!EMAIL_RX.test(email)) continue
    const prev = prospects.get(email)
    prospects.set(email, {
      firstName: c.firstName?.trim() ? firstNameOf(c.firstName) : (prev?.firstName ?? null),
      country: c.country ?? prev?.country ?? null,
      consent: c.consent,
      source: prev?.source ?? (c.source?.trim() || "liste de contacts professionnels"),
    })
  }
  for (const [email, p] of prospects) {
    if (seen.has(email) || declined.has(email)) continue
    seen.add(email)
    if (isBlocked(email)) continue
    const verdict = prospectVerdict(p.country, p.consent)
    if (verdict === "unknown-country") stats.unknownCountry++
    else if (verdict === "swiss-no-consent") stats.swissWithoutConsent++
    else if (verdict === "other-no-consent") stats.otherWithoutConsent++
    else {
      stats.prospects++
      recipients.push({ email, firstName: p.firstName, kind: "prospect", source: p.source })
    }
  }
  return { recipients, stats }
}
