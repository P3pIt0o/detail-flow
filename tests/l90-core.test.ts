import { describe, it, expect } from "vitest"
import {
  buildAudience,
  monthsAgo,
  smsSegmentCount,
  buildSmsText,
  smsWindowOpen,
  hourlyAllowance,
  insufficientCreditsMessage,
  campaignsEnabled,
  validateDraft,
  classifySmsFailure,
  personalize,
  buildCampaignEmailHtml,
  evaluateCampaignsSchema,
  CAMPAIGNS_REQUIRED_COLUMNS,
  CAMPAIGNS_REQUIRED_UNIQUE_INDEXES,
  localDate,
  campaignSummary,
  type HistoryRow,
} from "@/lib/campaigns/core"
import { makeCampaignToken, verifyCampaignToken, newRecipientRef, isValidRef } from "@/lib/campaigns/tokens"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const NO_UNSUB = { emails: new Set<string>(), phones: new Set<string>() }
const row = (o: Partial<HistoryRow>): HistoryRow => ({
  email: "a@ex.fr",
  phone: "0611111111",
  name: "Camille Martin",
  date: "2026-01-10",
  status: "completed",
  isDemo: false,
  serviceIds: [1],
  ...o,
})

describe("L90 — segments", () => {
  const today = "2026-11-28"

  it("monthsAgo gère les fins de mois", () => {
    expect(monthsAgo("2026-11-28", 3)).toBe("2026-08-28")
    expect(monthsAgo("2026-05-31", 3)).toBe("2026-02-28")
    expect(monthsAgo("2026-03-15", 12)).toBe("2025-03-15")
  })

  it("bornes 3 / 6 / 12 mois : pile N mois inclus, la veille exclue", () => {
    const rows = [
      row({ email: "pile3@ex.fr", phone: "0600000001", date: "2026-08-28" }),
      row({ email: "moins3@ex.fr", phone: "0600000002", date: "2026-08-29" }),
      row({ email: "pile6@ex.fr", phone: "0600000003", date: "2026-05-28" }),
      row({ email: "pile12@ex.fr", phone: "0600000004", date: "2025-11-28" }),
    ]
    const keys = (seg: "inactive_3m" | "inactive_6m" | "inactive_12m") =>
      buildAudience({ rows, segment: seg, channel: "email", today, unsubscribed: NO_UNSUB }).recipients.map((r) => r.contactKey)
    expect(keys("inactive_3m")).toEqual(["pile12@ex.fr", "pile3@ex.fr", "pile6@ex.fr"])
    expect(keys("inactive_6m")).toEqual(["pile12@ex.fr", "pile6@ex.fr"])
    expect(keys("inactive_12m")).toEqual(["pile12@ex.fr"])
  })

  it("la dernière visite compte : une visite récente sort le client du segment", () => {
    const rows = [row({ date: "2025-01-01" }), row({ date: "2026-11-01" })]
    expect(buildAudience({ rows, segment: "inactive_3m", channel: "email", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(0)
  })

  it("RDV à venir : ne compte pas comme visite et exclut des relances d'inactivité", () => {
    const rows = [row({ date: "2025-01-01" }), row({ date: "2026-12-05", status: "confirmed" })]
    expect(buildAudience({ rows, segment: "inactive_6m", channel: "email", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(0)
    // Uniquement un RDV à venir (jamais venu) : non contactable, même pour « tous ».
    const onlyFuture = [row({ date: "2026-12-05", status: "confirmed" })]
    expect(buildAudience({ rows: onlyFuture, segment: "all", channel: "email", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(0)
  })

  it("exclut annulées, acompte non payé et données de démonstration", () => {
    const rows = [
      row({ email: "x@ex.fr", phone: "0600000010", status: "cancelled" }),
      row({ email: "y@ex.fr", phone: "0600000011", status: "pending_deposit" }),
      row({ email: "z@ex.fr", phone: "0600000012", isDemo: true }),
      row({ email: "ok@ex.fr", phone: "0600000013", status: "confirmed" }),
    ]
    const r = buildAudience({ rows, segment: "all", channel: "email", today, unsubscribed: NO_UNSUB })
    expect(r.recipients.map((x) => x.contactKey)).toEqual(["ok@ex.fr"])
  })

  it("doublons : un e-mail (casse, espaces) ou un téléphone (formats) = un seul destinataire", () => {
    const rows = [
      row({ email: " Camille@Ex.fr ", phone: "06 11 11 11 11" }),
      row({ email: "camille@ex.fr", phone: "+33611111111", date: "2026-02-01" }),
    ]
    expect(buildAudience({ rows, segment: "all", channel: "email", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(1)
    const sms = buildAudience({ rows, segment: "all", channel: "sms", today, unsubscribed: NO_UNSUB }).recipients
    expect(sms).toHaveLength(1)
    expect(sms[0].contactKey).toBe("33611111111")
  })

  it("contact sans adresse pour le canal : ignoré", () => {
    const rows = [row({ email: "", phone: "abc" })]
    expect(buildAudience({ rows, segment: "all", channel: "email", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(0)
    expect(buildAudience({ rows, segment: "all", channel: "sms", today, unsubscribed: NO_UNSUB }).recipients).toHaveLength(0)
  })

  it("désinscrits exclus et comptés (e-mail OU téléphone désinscrit)", () => {
    const rows = [
      row({ email: "a@ex.fr", phone: "0600000020" }),
      row({ email: "b@ex.fr", phone: "0600000021" }),
      row({ email: "c@ex.fr", phone: "0600000022" }),
    ]
    const unsubscribed = { emails: new Set(["a@ex.fr"]), phones: new Set(["33600000021"]) }
    const r = buildAudience({ rows, segment: "all", channel: "email", today, unsubscribed })
    expect(r.recipients.map((x) => x.contactKey)).toEqual(["c@ex.fr"])
    expect(r.excludedUnsubscribed).toBe(2)
  })

  it("clients d'une prestation : seulement les visites passées de cette prestation", () => {
    const rows = [
      row({ email: "a@ex.fr", phone: "0600000030", serviceIds: [1, 2] }),
      row({ email: "b@ex.fr", phone: "0600000031", serviceIds: [3] }),
      row({ email: "c@ex.fr", phone: "0600000032", serviceIds: [2], date: "2026-12-10", status: "confirmed" }),
    ]
    const r = buildAudience({ rows, segment: "service", serviceId: 2, channel: "email", today, unsubscribed: NO_UNSUB })
    expect(r.recipients.map((x) => x.contactKey)).toEqual(["a@ex.fr"])
  })
})

describe("L90 — SMS : segments, texte, heures", () => {
  it("compte les segments GSM-7 et Unicode", () => {
    expect(smsSegmentCount("a".repeat(160))).toBe(1)
    expect(smsSegmentCount("a".repeat(161))).toBe(2)
    expect(smsSegmentCount("a".repeat(306))).toBe(2)
    expect(smsSegmentCount("a".repeat(307))).toBe(3)
    expect(smsSegmentCount("é".repeat(160))).toBe(1) // é est dans l'alphabet GSM
    expect(smsSegmentCount("ê".repeat(70))).toBe(1) // ê ne l'est pas : Unicode
    expect(smsSegmentCount("ê".repeat(71))).toBe(2)
    expect(smsSegmentCount("€".repeat(80))).toBe(1) // caractère d'extension = 2
    expect(smsSegmentCount("€".repeat(81))).toBe(2)
    expect(smsSegmentCount("")).toBe(0)
  })

  it("le texte SMS contient le nom de l'entreprise et le lien de désinscription (compté dans le coût)", () => {
    const url = "https://www.detailflow.fr/api/campaigns/desinscription?r=AAAAAAAAAAAAAAAA&t=" + "b".repeat(32)
    const t = buildSmsText("Bonjour {prénom}, on se revoit ?", { firstName: "Camille", companyName: "Lavage Pro", bookingUrl: "https://exemple.fr/r", unsubscribeUrl: url })
    expect(t).toContain("Lavage Pro")
    expect(t).toContain("Bonjour Camille, on se revoit ?")
    expect(t.endsWith(url)).toBe(true)
    expect(smsSegmentCount(t)).toBeGreaterThan(smsSegmentCount("Bonjour Camille, on se revoit ?"))
  })

  it("personnalisation : prénom absent → pas de « Bonjour , »", () => {
    expect(personalize("Bonjour {prénom}, à bientôt", "")).toBe("Bonjour, à bientôt")
    expect(personalize("Bonjour {prenom} !", "Léa")).toBe("Bonjour Léa !")
  })

  it("SMS seulement de 8 h à 20 h, heure de l'entreprise, jamais le dimanche", () => {
    const tz = "Europe/Paris"
    // 2026-11-27 = vendredi (UTC+1 en hiver)
    expect(smsWindowOpen(new Date("2026-11-27T06:59:00Z"), tz)).toBe(false) // 7:59
    expect(smsWindowOpen(new Date("2026-11-27T07:00:00Z"), tz)).toBe(true) // 8:00
    expect(smsWindowOpen(new Date("2026-11-27T18:59:00Z"), tz)).toBe(true) // 19:59
    expect(smsWindowOpen(new Date("2026-11-27T19:00:00Z"), tz)).toBe(false) // 20:00
    expect(smsWindowOpen(new Date("2026-11-29T10:00:00Z"), tz)).toBe(false) // dimanche
    // Fuseau de l'entreprise, pas celui du serveur
    expect(smsWindowOpen(new Date("2026-11-27T13:00:00Z"), "America/New_York")).toBe(true) // 8:00 NY
    expect(smsWindowOpen(new Date("2026-11-27T12:59:00Z"), "America/New_York")).toBe(false)
  })

  it("date locale de l'entreprise", () => {
    expect(localDate(new Date("2026-11-27T23:30:00Z"), "Europe/Paris")).toBe("2026-11-28")
  })
})

describe("L90 — limites, crédits, interrupteur", () => {
  it("100 messages par heure et par entreprise", () => {
    expect(hourlyAllowance(0)).toBe(100)
    expect(hourlyAllowance(99)).toBe(1)
    expect(hourlyAllowance(100)).toBe(0)
    expect(hourlyAllowance(150)).toBe(0)
  })

  it("message de crédits insuffisants avec le nombre manquant", () => {
    expect(insufficientCreditsMessage(48, 30)).toBe(
      "Il vous manque 18 crédits SMS (48 nécessaires, 30 disponibles). Aucun message n'a été envoyé.",
    )
    expect(insufficientCreditsMessage(31, 30)).toBe(
      "Il vous manque 1 crédit SMS (31 nécessaires, 30 disponibles). Aucun message n'a été envoyé.",
    )
  })

  it("interrupteur CAMPAIGNS_ENABLED : seul « true » active", () => {
    expect(campaignsEnabled({})).toBe(false)
    expect(campaignsEnabled({ CAMPAIGNS_ENABLED: "1" })).toBe(false)
    expect(campaignsEnabled({ CAMPAIGNS_ENABLED: "TRUE" })).toBe(false)
    expect(campaignsEnabled({ CAMPAIGNS_ENABLED: "true" })).toBe(true)
  })

  it("échec SMS : réseau ou réponse illisible = incertain (pas de renvoi), sinon échec", () => {
    expect(classifySmsFailure("Erreur réseau AllMySMS")).toBe("uncertain")
    expect(classifySmsFailure("Réponse AllMySMS invalide")).toBe("uncertain")
    expect(classifySmsFailure("Numéro de téléphone invalide.")).toBe("failed")
    expect(classifySmsFailure(undefined)).toBe("failed")
  })
})

describe("L90 — validation du brouillon", () => {
  const now = new Date("2026-11-28T10:00:00Z")
  const toInstant = (d: string, t: string) => new Date(`${d}T${t}:00Z`)
  const base = { segment: "inactive_6m", channel: "email", subject: "Bonjour", body: "Texte", sendMode: "now" }

  it("accepte un envoi immédiat", () => {
    const r = validateDraft(base, now, toInstant)
    expect(r.ok && r.draft.scheduledAt.getTime()).toBe(now.getTime())
  })

  it("refuse segment, canal inconnus, texte vide, objet e-mail vide", () => {
    expect(validateDraft({ ...base, segment: "vip" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, channel: "fax" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, body: "  " }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, subject: "" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, channel: "sms", subject: "", smsConsent: true }, now, toInstant).ok).toBe(true)
  })

  it("segment prestation : identifiant entier obligatoire", () => {
    expect(validateDraft({ ...base, segment: "service" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, segment: "service", serviceId: "12" }, now, toInstant).ok).toBe(true)
    expect(validateDraft({ ...base, segment: "service", serviceId: "1.5" }, now, toInstant).ok).toBe(false)
  })

  it("programmation : future et dans les 60 jours", () => {
    expect(validateDraft({ ...base, sendMode: "later", scheduledLocal: "2026-11-28T09:00" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, sendMode: "later", scheduledLocal: "2026-12-02T10:00" }, now, toInstant).ok).toBe(true)
    expect(validateDraft({ ...base, sendMode: "later", scheduledLocal: "2027-03-01T10:00" }, now, toInstant).ok).toBe(false)
    expect(validateDraft({ ...base, sendMode: "later", scheduledLocal: "n'importe quoi" }, now, toInstant).ok).toBe(false)
  })

  it("texte SMS trop long refusé", () => {
    expect(validateDraft({ ...base, channel: "sms", body: "a".repeat(481) }, now, toInstant).ok).toBe(false)
  })
})

describe("L90 — e-mail", () => {
  it("échappe le HTML et contient toujours le lien de désinscription", () => {
    const html = buildCampaignEmailHtml({
      companyName: "Lavage <Pro>",
      body: "Bonjour {prénom}\n<script>alert(1)</script>",
      firstName: "Camille",
      clickUrl: "https://ex.fr/c",
      unsubscribeUrl: "https://ex.fr/u",
    })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain("Lavage &lt;Pro&gt;")
    expect(html).toContain('href="https://ex.fr/u"')
    expect(html).toContain('href="https://ex.fr/c"')
    expect(html).toContain("Bonjour Camille<br>")
  })
})

describe("L90 — lien signé", () => {
  const secret = "s".repeat(32)

  it("référence aléatoire valide, différente à chaque appel", () => {
    const a = newRecipientRef()
    expect(isValidRef(a)).toBe(true)
    expect(a).not.toBe(newRecipientRef())
    expect(isValidRef("../etc")).toBe(false)
  })

  it("jeton : valide pour (tenant, réf, usage) ; falsifié, autre tenant ou autre usage refusé", () => {
    const ref = newRecipientRef()
    const t = makeCampaignToken("u", 7, ref, secret)
    expect(verifyCampaignToken("u", 7, ref, t, secret)).toBe(true)
    expect(verifyCampaignToken("u", 8, ref, t, secret)).toBe(false)
    expect(verifyCampaignToken("c", 7, ref, t, secret)).toBe(false)
    expect(verifyCampaignToken("u", 7, newRecipientRef(), t, secret)).toBe(false)
    expect(verifyCampaignToken("u", 7, ref, t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), secret)).toBe(false)
    expect(verifyCampaignToken("u", 7, ref, "", secret)).toBe(false)
    expect(verifyCampaignToken("u", 7, ref, t, "autre-secret-".repeat(3))).toBe(false)
  })
})

describe("L90 — historique", () => {
  const base = {
    segment: "inactive_6m" as const,
    serviceName: null,
    channel: "email" as const,
    scheduledAt: new Date("2026-12-02T09:00:00Z"),
    recipientsCount: 24,
    sent: 24,
    failed: 0,
    uncertain: 0,
    unsubscribed: 0,
    pending: 0,
    bookingsFromLink: 3,
  }

  it("envoyée : envoyés, échecs, ouvertures non disponibles, réservations depuis le lien", () => {
    expect(campaignSummary({ ...base, status: "done" }, "Europe/Paris")).toEqual({
      title: "Sans visite depuis 6 mois · E-mail",
      status: "Envoyée",
      detail: "24 envoyés · 0 échec · ouvertures non disponibles · 3 réservations depuis le lien",
      cancellable: false,
    })
  })

  it("programmée : date au fuseau de l'entreprise, annulable", () => {
    const s = campaignSummary({ ...base, status: "scheduled" }, "Europe/Paris")
    expect(s.status).toBe("Programmée le 02/12 à 10:00")
    expect(s.cancellable).toBe(true)
  })

  it("en cours (SMS) : progression et lignes à vérifier", () => {
    const s = campaignSummary({ ...base, channel: "sms", status: "sending", recipientsCount: 140, sent: 100, uncertain: 1 }, "Europe/Paris")
    expect(s.status).toBe("En cours")
    expect(s.detail).toBe("100 sur 140 envoyés · suite dans les prochaines heures (de 8 h à 20 h) · 1 à vérifier")
  })

  it("clients d'une prestation : nom de la prestation en titre", () => {
    expect(campaignSummary({ ...base, segment: "service", serviceName: "Lavage complet", status: "done" }, "Europe/Paris").title).toBe(
      "Lavage complet · E-mail",
    )
  })

  it("le cœur reste utilisable par l'interface (aucune dépendance node:crypto)", () => {
    const src = readFileSync(join(process.cwd(), "lib/campaigns/core.ts"), "utf8")
    expect(src).not.toMatch(/from "node:/)
  })
})

describe("L90 — schéma requis", () => {
  const cols = Object.entries(CAMPAIGNS_REQUIRED_COLUMNS).flatMap(([table_name, cs]) =>
    cs.map((column_name) => ({ table_name, column_name })),
  )
  const idx = CAMPAIGNS_REQUIRED_UNIQUE_INDEXES.map((indexname) => ({ indexname, indexdef: `CREATE UNIQUE INDEX ${indexname} ON x` }))

  it("complet = prêt ; colonne ou index unique manquant = indisponible", () => {
    expect(evaluateCampaignsSchema(cols, idx)).toBe(true)
    expect(evaluateCampaignsSchema(cols.slice(1), idx)).toBe(false)
    expect(evaluateCampaignsSchema(cols, idx.slice(1))).toBe(false)
    expect(evaluateCampaignsSchema(cols, idx.map((i) => ({ ...i, indexdef: "CREATE INDEX x" })))).toBe(false)
  })
})
