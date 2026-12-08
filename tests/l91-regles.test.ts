import { describe, expect, it } from "vitest"
import {
  AUTOMATION_TYPES,
  DEFAULT_BODIES,
  MAX_BODY_LENGTH,
  buildAutomationMessage,
  effectiveDelay,
  eventKeys,
  inactiveState,
  isValidDelay,
  maintenanceState,
  quoteState,
  renderBody,
  sanitizeBody,
  thanksDeadline,
  thanksState,
} from "@/lib/automations/rules"
import { journalLine } from "@/lib/automations/journal"

const vars = { prenom: "Léa", entreprise: "Brillance Auto", prestation: "Céramique", lien: "https://x.test/reservation?a=1&b=2" }

describe("L91 — textes", () => {
  it("quatre types, textes d'origine vouvoyés avec les variables connues", () => {
    expect(AUTOMATION_TYPES).toEqual(["maintenance", "quote", "inactive", "thanks"])
    for (const t of AUTOMATION_TYPES) {
      expect(DEFAULT_BODIES[t]).toMatch(/\{prenom\}/)
      expect(DEFAULT_BODIES[t]).toMatch(/\{entreprise\}/)
      expect(DEFAULT_BODIES[t]).not.toMatch(/\btu\b|\bton\b/i)
    }
  })

  it("remplace les variables et retire toute autre accolade", () => {
    expect(renderBody("Salut {prenom} de {entreprise} {inconnu} {lien} {", vars)).toBe(
      "Salut Léa de Brillance Auto https://x.test/reservation?a=1&b=2",
    )
    expect(renderBody("{ prenom }{secret}{{prestation}}", vars)).toBe("LéaCéramique")
  })

  it("500 caractères au plus ; vide = texte d'origine ; pas une chaîne = refusé", () => {
    expect(sanitizeBody("a".repeat(MAX_BODY_LENGTH))).toEqual({ ok: true, body: "a".repeat(MAX_BODY_LENGTH) })
    expect(sanitizeBody("a".repeat(MAX_BODY_LENGTH + 1))).toEqual({ ok: false })
    expect(sanitizeBody("   ")).toEqual({ ok: true, body: null })
    expect(sanitizeBody(null)).toEqual({ ok: true, body: null })
    expect(sanitizeBody(42)).toEqual({ ok: false })
  })

  it("le lien de désinscription est TOUJOURS ajouté, même si le pro retire tout", () => {
    const unsub = "https://x.test/api/flow/unsubscribe?c=1&k=a%40b.fr&t=zzz"
    for (const body of [null, "Texte libre sans variable", "{lien}"]) {
      const m = buildAutomationMessage({ type: "quote", body, vars, unsubscribeUrl: unsub })
      expect(m.text).toContain(`Ne plus recevoir : ${unsub}`)
      expect(m.html).toContain("Ne plus recevoir ces messages")
      expect(m.html).toContain("api/flow/unsubscribe?c=1&amp;k=a%40b.fr")
    }
  })

  it("e-mail : le HTML saisi par le pro est échappé", () => {
    const m = buildAutomationMessage({
      type: "thanks",
      body: "<script>alert(1)</script> <b>Bonjour</b> {prenom}",
      vars,
      unsubscribeUrl: "https://x.test/u",
    })
    expect(m.html).not.toContain("<script>")
    expect(m.html).not.toContain("<b>")
    expect(m.html).toContain("&lt;script&gt;")
  })
})

describe("L91 — délais", () => {
  it("devis : 2, 3, 5, 7, 14 jours (3 par défaut) ; inactif : 3, 6, 9, 12 mois (6 par défaut)", () => {
    expect(effectiveDelay("quote", null)).toBe(3)
    expect(effectiveDelay("quote", 4)).toBe(3)
    expect(effectiveDelay("quote", 14)).toBe(14)
    expect(effectiveDelay("inactive", undefined)).toBe(6)
    expect(isValidDelay("inactive", 12)).toBe(true)
    expect(isValidDelay("inactive", 5)).toBe(false)
    expect(isValidDelay("thanks", 3)).toBe(false)
    expect(isValidDelay("maintenance", null)).toBe(true)
  })
})

describe("L91 — échéances", () => {
  it("entretien : fin de mois ramenée au dernier jour, rattrapage 30 jours", () => {
    expect(maintenanceState("2026-08-31", 6, "2027-02-27")).toBe("early")
    expect(maintenanceState("2026-08-31", 6, "2027-02-28")).toBe("due")
    expect(maintenanceState("2026-08-31", 6, "2027-03-30")).toBe("due")
    expect(maintenanceState("2026-08-31", 6, "2027-03-31")).toBe("missed")
  })

  it("devis : N jours après l'envoi, une relance rattrapée jusqu'à 30 jours", () => {
    expect(quoteState("2026-12-01", 3, "2026-12-03")).toBe("early")
    expect(quoteState("2026-12-01", 3, "2026-12-04")).toBe("due")
    expect(quoteState("2026-12-01", 3, "2027-01-03")).toBe("due")
    expect(quoteState("2026-12-01", 3, "2027-01-04")).toBe("missed")
  })

  it("client inactif : dernière visite + N mois, rattrapage 30 jours", () => {
    expect(inactiveState("2026-06-10", 6, "2026-12-09")).toBe("early")
    expect(inactiveState("2026-06-10", 6, "2026-12-10")).toBe("due")
    expect(inactiveState("2026-06-10", 6, "2027-01-09")).toBe("due")
    expect(inactiveState("2026-06-10", 6, "2027-01-10")).toBe("missed")
  })

  it("remerciement : après la fin de la visite, au plus 48 h", () => {
    const end = new Date("2026-12-05T10:00:00Z")
    expect(thanksState(end, new Date("2026-12-05T09:59:00Z"))).toBe("wait")
    expect(thanksState(end, new Date("2026-12-05T10:00:00Z"))).toBe("due")
    expect(thanksState(end, new Date("2026-12-07T10:00:00Z"))).toBe("due")
    expect(thanksState(end, new Date("2026-12-07T10:00:01Z"))).toBe("missed")
    expect(thanksDeadline(end).toISOString()).toBe("2026-12-07T10:00:00.000Z")
  })

  it("clés d'évènement uniques par type", () => {
    expect(eventKeys.maintenance(5, 2)).toBe("maint:5:2")
    expect(eventKeys.quote(9)).toBe("quote:9")
    expect(eventKeys.inactive("a@b.fr", "2026-06-10")).toBe("inactive:a@b.fr:2026-06-10")
    expect(eventKeys.thanks(7)).toBe("thanks:7")
  })
})

describe("L91 — journal par client", () => {
  const at = new Date("2026-03-12T10:00:00Z")
  it("phrases lisibles avec jour et canal", () => {
    expect(journalLine({ type: "maintenance", status: "sent", channel: "sms", at }, "Europe/Paris")).toBe("Rappel d'entretien envoyé le 12 mars par SMS")
    expect(journalLine({ type: "quote", status: "sent", channel: "email", at }, "Europe/Paris")).toBe("Relance de devis envoyée le 12 mars par e-mail")
    expect(journalLine({ type: "thanks", status: "failed", channel: null, at }, "Europe/Paris")).toContain("l'envoi a échoué")
  })
})
