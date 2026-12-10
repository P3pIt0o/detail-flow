import { describe, expect, it } from "vitest"
import { buildAudience, firstNameOf, firstNameOfFullName, guessLeadCountry, prospectVerdict, type BlockReason } from "@/lib/newsletter/recipients"
import { normalizeCountry, parseConsent, parseContactsCsv } from "@/lib/newsletter/csv"

const acc = (email: string, extra: Partial<{ name: string; emailVerified: boolean; superAdmin: boolean }> = {}) => ({
  email,
  name: "Julie Martin",
  emailVerified: true,
  superAdmin: false,
  ...extra,
})
const lead = (email: string, phone: string | null = null, status = "new") => ({ email, contactName: "Paul Durand", phone, status })
const imp = (email: string, country: string | null, consent = false, source: string | null = "salon") => ({
  email,
  firstName: "Marc",
  country,
  consent,
  source,
})
const none = new Map<string, BlockReason>()

describe("L109 — destinataires", () => {
  it("comptes : super-admins et e-mails non vérifiés exclus, prénom deviné", () => {
    const { recipients, stats } = buildAudience({
      accounts: [acc("a@garage.fr"), acc("boss@detailflow.fr", { superAdmin: true }), acc("new@garage.fr", { emailVerified: false })],
      betaLeads: [],
      imported: [],
      blocked: none,
    })
    expect(recipients).toEqual([{ email: "a@garage.fr", firstName: "Julie", kind: "account", source: null, companyName: null }])
    expect(stats.accounts).toBe(1)
    expect(stats.unverified).toBe(1)
  })

  it("compte prioritaire sur un prospect de même adresse (casse ignorée)", () => {
    const { recipients } = buildAudience({
      accounts: [acc("Julie@Garage.fr")],
      betaLeads: [lead("julie@garage.fr", "+41790000000")],
      imported: [imp("JULIE@garage.fr", "CH")],
      blocked: none,
    })
    expect(recipients).toHaveLength(1)
    expect(recipients[0].kind).toBe("account")
  })

  it("désinscrit, rebond et plainte exclus, quelle que soit la source", () => {
    const blocked = new Map<string, BlockReason>([
      ["a@garage.fr", "unsubscribed"],
      ["b@garage.fr", "bounced"],
      ["c@garage.fr", "complained"],
    ])
    const { recipients, stats } = buildAudience({
      accounts: [acc("a@garage.fr")],
      betaLeads: [lead("b@garage.fr")],
      imported: [imp("c@garage.fr", "FR")],
      blocked,
    })
    expect(recipients).toEqual([])
    expect(stats.unsubscribed).toBe(1)
    expect(stats.inError).toBe(2)
  })

  it("Suisse sans accord et pays inconnu exclus ; Suisse avec accord et France envoyés", () => {
    const { recipients, stats } = buildAudience({
      accounts: [],
      betaLeads: [lead("ch@garage.ch"), lead("inconnu@gmail.com"), lead("fr@gmail.com", "+33 6 12 34 56 78"), lead("bale@gmail.com", "061 123 45 67"), lead("refus@garage.fr", null, "declined")],
      imported: [imp("chok@gmail.com", "CH", true), imp("be@gmail.com", "BE", false), imp("x@gmail.com", null)],
      blocked: none,
    })
    expect(recipients.map((r) => r.email).sort()).toEqual(["chok@gmail.com", "fr@gmail.com"])
    expect(stats.swissWithoutConsent).toBe(1)
    expect(stats.otherWithoutConsent).toBe(1)
    // Prospect bêta de Bâle (061…, sans indicatif) : pays inconnu, donc jamais envoyé.
    expect(stats.unknownCountry).toBe(3)
  })

  it("le pays de l'import prime sur celui deviné du prospect bêta", () => {
    const { recipients } = buildAudience({
      accounts: [],
      betaLeads: [lead("pro@gmail.com", "+41 79 000 00 00")],
      imported: [imp("pro@gmail.com", "FR")],
      blocked: none,
    })
    expect(recipients).toHaveLength(1)
    expect(recipients[0].source).toBe("demande d'accès bêta")
  })

  it("prospect bêta « declined » présent dans un CSV (même avec accord) → jamais envoyé", () => {
    const { recipients, stats } = buildAudience({
      accounts: [],
      betaLeads: [
        lead("Refus@Garage.fr", null, "declined"),
        lead("double@garage.fr", null, "new"),
        lead("double@garage.fr", null, "declined"),
      ],
      imported: [imp("refus@garage.fr", "FR", true), imp("double@garage.fr", "FR", true)],
      blocked: none,
    })
    expect(recipients).toEqual([])
    expect(stats.prospects).toBe(0)
  })

  it("devinette du pays des prospects bêta", () => {
    expect(guessLeadCountry("a@b.ch", null)).toBe("CH")
    expect(guessLeadCountry("a@gmail.com", "0041 79 000")).toBe("CH")
    expect(guessLeadCountry("a@gmail.fr", "+41 79")).toBe("CH")
    expect(guessLeadCountry("a@gmail.com", "+33 6 00")).toBe("FR")
    // Numéro national en 06 : ambigu (Suisse 061, 062…), donc pays inconnu sans adresse en .fr (aucun envoi).
    expect(guessLeadCountry("a@gmail.com", "06.12.34.56.78")).toBe(null)
    expect(guessLeadCountry("a@gmail.com", "061 123 45 67")).toBe(null)
    expect(guessLeadCountry("a@gmail.com", "062 212 00 00")).toBe(null)
    expect(guessLeadCountry("a@orange.fr", null)).toBe("FR")
    expect(guessLeadCountry("a@gmail.com", "07 12")).toBe(null)
    // Indicatif étranger autre que +33 : inconnu, même avec une adresse en .fr (pas d'envoi sans accord).
    expect(guessLeadCountry("a@orange.fr", "+32 470 00 00 00")).toBe(null)
    expect(guessLeadCountry("a@orange.fr", "0032 470")).toBe(null)
    expect(guessLeadCountry("a@orange.fr", "0033 6 12")).toBe("FR")
    expect(prospectVerdict(null, true)).toBe("unknown-country")
  })

  it("prénom : premier mot plausible, sinon « Bonjour, »", () => {
    expect(firstNameOf("julie martin")).toBe("Julie")
    expect(firstNameOf("")).toBe(null)
    expect(firstNameOf("<script>")).toBe(null)
    expect(firstNameOf("J")).toBe(null)
    // Compte : nom d'un seul mot (souvent l'entreprise) → « Bonjour, ».
    expect(firstNameOfFullName("Detailing")).toBe(null)
    expect(firstNameOfFullName("julie martin")).toBe("Julie")
    const { recipients } = buildAudience({
      accounts: [{ email: "pro@garage.fr", name: "Lavauto", emailVerified: true, superAdmin: false }],
      betaLeads: [],
      imported: [],
      blocked: new Map(),
    })
    expect(recipients[0].firstName).toBe(null)
  })
})

describe("L109 — import CSV", () => {
  it("séparateur ; avec BOM, accents dans l'en-tête et guillemets", () => {
    const csv = '﻿email;prénom;entreprise;pays;source;accord\r\n"Julie@Garage.fr";Julie;"Garage ""Le Brillant""; Lyon";France;salon;oui\r\nmauvais;X;;;;\r\n'
    const r = parseContactsCsv(csv)
    expect(r.rows).toEqual([
      { email: "julie@garage.fr", firstName: "Julie", company: 'Garage "Le Brillant"; Lyon', country: "FR", consent: true, source: "salon" },
    ])
    expect(r.rejected).toEqual([{ line: 3, reason: "E-mail invalide" }])
  })

  it("séparateur , et colonnes facultatives absentes", () => {
    const r = parseContactsCsv("email,pays,accord\npro@exemple.ch,Suisse,non\nautre@exemple.com,,\n")
    expect(r.rows.map((x) => [x.email, x.country, x.consent])).toEqual([
      ["pro@exemple.ch", "CH", false],
      ["autre@exemple.com", null, false],
    ])
  })

  it("colonne email absente → refus clair", () => {
    expect(parseContactsCsv("nom;pays\nx;FR").rejected[0].reason).toMatch(/email/)
  })

  it("doublons fusionnés (dernière ligne gagne)", () => {
    const r = parseContactsCsv("email;pays\na@b.fr;CH\nA@B.fr;FR\n")
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].country).toBe("FR")
  })

  it("pays saisi mais non reconnu → « autre » (XX) : jamais de repli sur un pays deviné", () => {
    const r = parseContactsCsv("email;pays\na@b.fr;Suisse romande\n")
    expect(r.rows[0].country).toBe("XX")
  })

  it("pays et accord normalisés", () => {
    expect(normalizeCountry("suisse")).toBe("CH")
    expect(normalizeCountry("FR")).toBe("FR")
    expect(normalizeCountry("Allemagne")).toBe(null)
    expect(parseConsent("Oui")).toBe(true)
    expect(parseConsent("")).toBe(false)
  })
})
