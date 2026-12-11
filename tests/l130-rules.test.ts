import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  addMonthsYmd,
  contactKey,
  detectWeatherAlert,
  followupState,
  normalizeFrenchMobilePhone,
  parseDiscountCents,
  pickChannel,
  seasonFor,
  todayInTz,
  withinSendHours,
} from "@/lib/flow/automation/rules"
import { followupMessage, seasonMessage, weatherMessage } from "@/lib/flow/automation/messages"
import { makeFlowOptOutToken, verifyFlowOptOutToken, buildFlowUnsubscribeUrl } from "@/lib/flow/automation/unsubscribe"
import { detailingAutomationPack } from "@/lib/flow/packs/detailing/automation"
import { resolveWeatherApiUrl } from "@/lib/flow/automation/weather"

describe("L130 — pack métier detailing", () => {
  it("céramique 6 mois, nettoyage complet 3 mois, le reste jamais", () => {
    expect(detailingAutomationPack.defaultFollowupMonths("Protection Céramique 3 ans")).toBe(6)
    expect(detailingAutomationPack.defaultFollowupMonths("Nettoyage complet")).toBe(3)
    expect(detailingAutomationPack.defaultFollowupMonths("Lavage extérieur")).toBe(1) // L136
    expect(detailingAutomationPack.defaultFollowupMonths("Pose de film")).toBeNull()
  })
  it("saisons : après l'hiver (mars-avril), après le pollen (juin-mi-juillet)", () => {
    const s = detailingAutomationPack.seasons
    expect(seasonFor(s, "2027-03-01")?.season.key).toBe("after_winter")
    expect(seasonFor(s, "2027-04-30")?.year).toBe(2027)
    expect(seasonFor(s, "2027-05-01")).toBeNull()
    expect(seasonFor(s, "2027-07-15")?.season.key).toBe("after_pollen")
    expect(seasonFor(s, "2027-07-16")).toBeNull()
  })
  it("le code générique lib/flow/automation ne contient aucun mot du métier", () => {
    for (const f of readdirSync("lib/flow/automation")) {
      // Seule la ligne d'import qui branche le pack (pack.ts) peut citer le pack.
      const src = readFileSync(`lib/flow/automation/${f}`, "utf8")
        .split("\n")
        .filter((l) => !l.startsWith("import "))
        .join("\n")
        .toLowerCase()
      for (const word of ["céramique", "ceramique", "detailing", "véhicule", "voiture", "lavage", "polish"]) {
        expect(src, `${f} contient « ${word} »`).not.toContain(word)
      }
    }
  })
})

describe("L130 — règles", () => {
  it("relance : due au bon délai, pas avant, pas rattrapée au-delà de 30 jours", () => {
    expect(addMonthsYmd("2026-08-31", 6)).toBe("2027-02-28")
    expect(followupState("2026-05-10", 6, "2026-11-09")).toBe("early")
    expect(followupState("2026-05-10", 6, "2026-11-10")).toBe("due")
    expect(followupState("2026-05-10", 6, "2026-12-10")).toBe("due")
    expect(followupState("2026-05-10", 6, "2026-12-11")).toBe("missed")
  })

  it("météo : pluie forte (≥ 4 mm/h) ou gel (≤ 0 °C) pendant le créneau seulement", () => {
    const hours = ["2026-12-01T08:00Z", "2026-12-01T09:00Z", "2026-12-01T10:00Z", "2026-12-01T11:00Z"].map((t) => new Date(t))
    const th = detailingAutomationPack.weather
    const f = { time: hours, precipitation: [0, 3.9, 0, 9], temperature: [5, 5, 5, 5] }
    const start = new Date("2026-12-01T09:00Z")
    const end = new Date("2026-12-01T11:00Z")
    expect(detectWeatherAlert(f, start, end, th)).toBeNull()
    expect(detectWeatherAlert({ ...f, precipitation: [0, 4, 0, 0] }, start, end, th)).toEqual({ kind: "rain", at: hours[1] })
    expect(detectWeatherAlert({ ...f, temperature: [5, 5, 0, 5] }, start, end, th)).toEqual({ kind: "frost", at: hours[2] })
    expect(detectWeatherAlert({ ...f, temperature: [-3, 5, 5, -2] }, start, end, th)).toBeNull()
  })

  it("remise : facultative, en euros, strictement inférieure au prix", () => {
    expect(parseDiscountCents("", 12900)).toEqual({ ok: true, cents: null })
    expect(parseDiscountCents("10,50", 12900)).toEqual({ ok: true, cents: 1050 })
    expect(parseDiscountCents("0", 12900).ok).toBe(false)
    expect(parseDiscountCents("129", 12900).ok).toBe(false)
    expect(parseDiscountCents("-5", 12900).ok).toBe(false)
    expect(parseDiscountCents("abc", 12900).ok).toBe(false)
  })

  it("canal : SMS si mobile français, droit et solde ; sinon e-mail ; sinon rien", () => {
    expect(normalizeFrenchMobilePhone("06 12 34 56 78")).toBe("33612345678")
    expect(normalizeFrenchMobilePhone("+32 470 12 34 56")).toBeNull()
    expect(normalizeFrenchMobilePhone("01 23 45 67 89")).toBeNull()
    const base = { phone: "0612345678", email: "a@b.fr", smsAllowed: true, smsBalance: 3 }
    expect(pickChannel(base)).toBe("sms")
    expect(pickChannel({ ...base, smsBalance: 0 })).toBe("email")
    expect(pickChannel({ ...base, smsAllowed: false })).toBe("email")
    expect(pickChannel({ ...base, phone: "+32470123456" })).toBe("email")
    expect(pickChannel({ ...base, smsBalance: 0, email: "pas-un-email" })).toBeNull()
  })

  it("clé de contact stable (e-mail normalisé, sinon mobile)", () => {
    expect(contactKey(" Paul@Mail.FR ", "0612345678")).toBe("paul@mail.fr")
    expect(contactKey("", "0612345678")).toBe("tel:33612345678")
    expect(contactKey("x", "0123")).toBeNull()
  })

  it("envoi automatique entre 9 h et 19 h, heure de l'entreprise", () => {
    expect(withinSendHours(new Date("2026-12-01T07:59:00Z"), "Europe/Paris")).toBe(false)
    expect(withinSendHours(new Date("2026-12-01T08:00:00Z"), "Europe/Paris")).toBe(true)
    expect(withinSendHours(new Date("2026-12-01T17:59:00Z"), "Europe/Paris")).toBe(true)
    expect(withinSendHours(new Date("2026-12-01T18:00:00Z"), "Europe/Paris")).toBe(false)
    expect(todayInTz(new Date("2026-12-01T23:30:00Z"), "Europe/Paris")).toBe("2026-12-02")
  })
})

describe("L130 — messages et désinscription", () => {
  it("relance et offre portent le lien de désinscription ; signé du nom de l'entreprise", () => {
    const f = followupMessage({ name: "Paul Durand", companyName: "Atelier Julien", serviceName: "Céramique", bookingUrl: "https://r", unsubscribeUrl: "https://u" })
    expect(f.text).toContain("Bonjour Paul")
    expect(f.text).toContain("https://u")
    expect(f.text).toContain("Atelier Julien")
    expect(f.html).toContain("https://u")
    const s = seasonMessage({ name: "Paul", companyName: "A", seasonLabel: "après l'hiver", serviceName: "Nettoyage complet", priceCents: 12900, discountCents: null, bookingUrl: "https://r", unsubscribeUrl: "https://u" })
    expect(s.text).toContain("129 €")
    expect(s.text).not.toMatch(/remise/i)
    const d = seasonMessage({ name: "Paul", companyName: "A", seasonLabel: "après l'hiver", serviceName: "N", priceCents: 12900, discountCents: 1000, bookingUrl: "https://r", unsubscribeUrl: "https://u" })
    expect(d.text).toContain("10 € de remise")
  })
  it("météo : lien de gestion si disponible, sinon lien de réservation ; échappe le HTML", () => {
    const w = weatherMessage({ name: "<b>Sophie</b>", companyName: "A", kind: "rain", whenLabel: "2 mars à 10:00", manageUrl: "https://m", bookingUrl: "https://r" })
    expect(w.text).toContain("https://m")
    expect(w.html).not.toContain("<b>Sophie")
    const w2 = weatherMessage({ name: "S", companyName: "A", kind: "frost", whenLabel: "x", manageUrl: null, bookingUrl: "https://r" })
    expect(w2.text).toContain("https://r")
    expect(w2.text).toMatch(/gel/i)
  })
  it("jeton : lié à l'entreprise et au contact ; falsifié refusé", () => {
    const t = makeFlowOptOutToken(1, "paul@mail.fr", "secret")
    expect(verifyFlowOptOutToken(1, "paul@mail.fr", t, "secret")).toBe(true)
    expect(verifyFlowOptOutToken(2, "paul@mail.fr", t, "secret")).toBe(false)
    expect(verifyFlowOptOutToken(1, "autre@mail.fr", t, "secret")).toBe(false)
    expect(verifyFlowOptOutToken(1, "paul@mail.fr", t.slice(0, -1) + "x", "secret")).toBe(false)
    expect(buildFlowUnsubscribeUrl(1, "paul@mail.fr", { BETTER_AUTH_SECRET: "s", NEXT_PUBLIC_ROOT_DOMAIN: "detailflow.test" })).toMatch(
      /^https:\/\/detailflow\.test\/api\/flow\/unsubscribe\?c=1&k=paul%40mail\.fr&t=/,
    )
    expect(buildFlowUnsubscribeUrl(1, "paul@mail.fr", { NEXT_PUBLIC_ROOT_DOMAIN: "detailflow.test" })).toBeNull()
  })
  it("URL météo : https uniquement, valeur par défaut Open-Meteo", () => {
    expect(resolveWeatherApiUrl({})).toBe("https://api.open-meteo.com/v1/forecast")
    expect(resolveWeatherApiUrl({ FLOW_WEATHER_API_URL: "http://evil.test" })).toBe("https://api.open-meteo.com/v1/forecast")
    expect(resolveWeatherApiUrl({ FLOW_WEATHER_API_URL: "https://meteo.test/v1/forecast" })).toBe("https://meteo.test/v1/forecast")
  })
  it(".env.example documente FLOW_WEATHER_API_URL", () => {
    expect(readFileSync(".env.example", "utf8")).toMatch(/^#?\s*FLOW_WEATHER_API_URL=/m)
  })
})
