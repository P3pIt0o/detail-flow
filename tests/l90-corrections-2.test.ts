/**
 * L90 — corrections de la boucle de revue 2 (revue métier @e76d9b5).
 *  - consentement SMS (fiche : « consentement respecté (RGPD) ») : une campagne SMS est
 *    refusée côté serveur tant que le pro n'a pas confirmé que ses clients ont accepté
 *    de recevoir ses SMS ; l'e-mail n'est pas concerné ;
 *  - durée estimée de l'envoi affichée d'après la limite horaire.
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { validateDraft, estimatedSendLabel, CAMPAIGN_HOURLY_LIMIT, SMS_CONSENT_ERROR } from "@/lib/campaigns/core"

const NOW = new Date("2026-11-27T10:00:00Z")
const toInstant = () => null
const base = { segment: "inactive_6m", channel: "sms", body: "Bonjour {prénom}", sendMode: "now" }

describe("L90 — consentement SMS", () => {
  it("refuse une campagne SMS sans confirmation du consentement", () => {
    expect(validateDraft({ ...base }, NOW, toInstant)).toEqual({ ok: false, error: SMS_CONSENT_ERROR })
    expect(validateDraft({ ...base, smsConsent: "true" }, NOW, toInstant)).toEqual({ ok: false, error: SMS_CONSENT_ERROR })
    expect(validateDraft({ ...base, smsConsent: false }, NOW, toInstant)).toEqual({ ok: false, error: SMS_CONSENT_ERROR })
  })
  it("accepte une campagne SMS confirmée", () => {
    expect(validateDraft({ ...base, smsConsent: true }, NOW, toInstant).ok).toBe(true)
  })
  it("n'exige rien pour l'e-mail", () => {
    expect(validateDraft({ ...base, channel: "email", subject: "Objet" }, NOW, toInstant).ok).toBe(true)
  })
  it("l'action serveur transmet la confirmation et l'assistant l'affiche", () => {
    const actions = readFileSync("app/admin/(dashboard)/clients/campagnes/actions.ts", "utf8")
    expect(actions).toMatch(/smsConsent:\s*o\.smsConsent/)
    const wizard = readFileSync("components/admin/campaigns/campaign-wizard.tsx", "utf8")
    expect(wizard).toContain("smsConsent")
    expect(wizard).toContain("estimatedSendLabel")
  })
})

describe("L90 — durée estimée", () => {
  it("moins d'une heure jusqu'à la limite horaire", () => {
    expect(estimatedSendLabel(1, "email")).toBe("moins d'une heure")
    expect(estimatedSendLabel(CAMPAIGN_HOURLY_LIMIT, "email")).toBe("moins d'une heure")
  })
  it("arrondi à l'heure supérieure au-delà", () => {
    expect(estimatedSendLabel(CAMPAIGN_HOURLY_LIMIT + 1, "email")).toBe("environ 2 heures")
    expect(estimatedSendLabel(5 * CAMPAIGN_HOURLY_LIMIT, "email")).toBe("environ 5 heures")
  })
  it("SMS : rappelle la plage d'envoi quand l'envoi dure", () => {
    expect(estimatedSendLabel(5 * CAMPAIGN_HOURLY_LIMIT, "sms")).toBe("environ 5 heures d'envoi, entre 8 h et 20 h")
    expect(estimatedSendLabel(10, "sms")).toBe("moins d'une heure")
  })
  it("aucun destinataire : vide", () => {
    expect(estimatedSendLabel(0, "email")).toBe("")
  })
})
