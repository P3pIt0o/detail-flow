import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { computeFleetPrice, parseEurosToCents, FLEET_MAX_VEHICLES } from "@/lib/prospection/fleet"
import { buildFollowupEmail, nextFollowupState, parseProspectInput, type FollowupState } from "@/lib/prospection/rules"
import { APPROCHE, CONTRAT_PRO, OFFRE_PRO, PARTICULIERS, CIBLES_PRO, particulierTip, tipForStage } from "@/lib/prospection/conseils"
import { PROSPECT_STAGES, STAGE_LABELS, defaultFollowupMessage } from "@/lib/prospection/stages"
import { TARGETS, PROSPECT_TARGETS, SEARCH_RADII } from "@/lib/prospection/targets"
import { prospectsToCsv } from "@/lib/prospection/service"
import { planFeature } from "@/lib/licensing/registry"
import { LICENSE_PLANS } from "@/lib/licensing/types"
import { LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"

const DAY = 86_400_000
const NOW = new Date("2026-12-01T09:00:00Z")

describe("droit pro_prospecting par offre", () => {
  it("FREE et ESSENTIAL refusés ; PRO, BUSINESS, ENTERPRISE, FOUNDER acceptés", () => {
    const expected: Record<string, boolean> = { FREE: false, ESSENTIAL: false, PRO: true, BUSINESS: true, ENTERPRISE: true, FOUNDER: true }
    for (const plan of LICENSE_PLANS) expect(planFeature(plan, "pro_prospecting"), plan).toBe(expected[plan])
  })

  it("seule la ligne « Prospection pro » est ajoutée, sur Indépendant, adossée au droit", () => {
    // Offre unique en vigueur : la carte Indépendant (PRO) ne vit plus que dans les offres historiques.
    const legacy = (plan: string) => LEGACY_COMMERCIAL_PLANS.find((p) => p.licensePlan === plan)
    expect(legacy("PRO")?.highlights.at(-1)).toBe("Prospection pro")
    expect(legacy("PRO")?.includedFeatures).toContain("pro_prospecting")
    expect(legacy("FREE")?.highlights.join(" ")).not.toMatch(/Prospection/)
    expect(legacy("BUSINESS")?.highlights.join(" ")).not.toMatch(/Prospection pro/)
  })
})

describe("calculateur « prix pour une flotte » (centimes)", () => {
  it("forfait = véhicules × passages × prix, aucune remise", () => {
    expect(computeFleetPrice({ vehicles: 12, visitsPerMonth: 2, unitPriceCents: 3990, employeeMonthlyCostCents: null })).toEqual({
      ok: true,
      monthlyCents: 95760,
      visitsPerMonthTotal: 24,
      differenceCents: null,
    })
  })

  it("écart avec le coût du salarié saisi (positif ou négatif)", () => {
    const r = computeFleetPrice({ vehicles: 10, visitsPerMonth: 4, unitPriceCents: 5000, employeeMonthlyCostCents: 250000 })
    expect(r.ok && r.differenceCents).toBe(50000)
    const r2 = computeFleetPrice({ vehicles: 10, visitsPerMonth: 4, unitPriceCents: 5000, employeeMonthlyCostCents: 100000 })
    expect(r2.ok && r2.differenceCents).toBe(-100000)
  })

  it("bornes : 0 véhicule, trop de véhicules, passages hors 1-31, décimales, négatifs refusés", () => {
    const base = { vehicles: 1, visitsPerMonth: 1, unitPriceCents: 100, employeeMonthlyCostCents: null }
    expect(computeFleetPrice({ ...base, vehicles: 0 })).toEqual({ ok: false, field: "vehicles" })
    expect(computeFleetPrice({ ...base, vehicles: FLEET_MAX_VEHICLES + 1 })).toEqual({ ok: false, field: "vehicles" })
    expect(computeFleetPrice({ ...base, vehicles: 1.5 })).toEqual({ ok: false, field: "vehicles" })
    expect(computeFleetPrice({ ...base, visitsPerMonth: 0 })).toEqual({ ok: false, field: "visitsPerMonth" })
    expect(computeFleetPrice({ ...base, visitsPerMonth: 32 })).toEqual({ ok: false, field: "visitsPerMonth" })
    expect(computeFleetPrice({ ...base, unitPriceCents: -1 })).toEqual({ ok: false, field: "unitPriceCents" })
    expect(computeFleetPrice({ ...base, employeeMonthlyCostCents: -5 })).toEqual({ ok: false, field: "employeeMonthlyCostCents" })
    const max = computeFleetPrice({ vehicles: 1000, visitsPerMonth: 31, unitPriceCents: 1_000_000, employeeMonthlyCostCents: null })
    expect(max.ok && Number.isSafeInteger(max.monthlyCents)).toBe(true)
  })

  it("saisie en euros → centimes entiers", () => {
    expect(parseEurosToCents("49")).toBe(4900)
    expect(parseEurosToCents("49,9")).toBe(4990)
    expect(parseEurosToCents("1 200,05 €")).toBe(120005)
    expect(parseEurosToCents("")).toBeNull()
    expect(parseEurosToCents("12,345")).toBeNaN()
    expect(parseEurosToCents("-3")).toBeNaN()
    expect(parseEurosToCents("abc")).toBeNaN()
  })
})

describe("validation d'une fiche prospect", () => {
  it("nom obligatoire, e-mail et date vérifiés, e-mail mis en minuscules", () => {
    expect(parseProspectInput({ name: "" }).ok).toBe(false)
    expect(parseProspectInput({ name: "x".repeat(161) }).ok).toBe(false)
    expect(parseProspectInput({ name: "A", email: "pas-un-mail" }).ok).toBe(false)
    expect(parseProspectInput({ name: "A", nextActionDate: "2026-02-30" }).ok).toBe(false)
    expect(parseProspectInput({ name: "A", phone: "<script>" }).ok).toBe(false)
    expect(parseProspectInput({ name: "A", target: "banques" }).ok).toBe(false)
    expect(parseProspectInput({ name: "A", followupEnabled: "oui" }).ok).toBe(false)
    const ok = parseProspectInput({ name: " Garage ", email: "Contact@Garage.TEST", nextActionDate: "2026-12-03" })
    expect(ok.ok && ok.data).toMatchObject({ name: "Garage", email: "contact@garage.test", stage: "to_contact", followupDelayDays: 7, followupEnabled: false })
  })
})

describe("état de la relance (pur)", () => {
  const prev = (over: Partial<FollowupState> = {}): FollowupState => ({
    stage: "interested",
    quoteSentAt: null,
    followupDueAt: null,
    followupStatus: null,
    followupReason: null,
    ...over,
  })
  const input = { stage: "quote_sent" as const, followupEnabled: true, followupDelayDays: 7, email: "a@b.fr" }

  it("nouveau devis : prévue à J+délai", () => {
    const s = nextFollowupState(prev(), input, NOW)
    expect(s.followupStatus).toBe("pending")
    expect(s.followupDueAt?.getTime()).toBe(NOW.getTime() + 7 * DAY)
    expect(s.quoteSentAt?.getTime()).toBe(NOW.getTime())
  })

  it("relance non cochée : rien de prévu", () => {
    expect(nextFollowupState(prev(), { ...input, followupEnabled: false }, NOW).followupStatus).toBeNull()
  })

  it("déjà envoyée ou en échec : jamais réarmée pour le même devis", () => {
    const sent = prev({ stage: "quote_sent", followupStatus: "sent", quoteSentAt: new Date(NOW.getTime() - 10 * DAY) })
    expect(nextFollowupState(sent, input, NOW).followupStatus).toBe("sent")
    const failed = prev({ stage: "quote_sent", followupStatus: "failed" })
    expect(nextFollowupState(failed, input, NOW).followupStatus).toBe("failed")
  })

  it("envoi en cours : rien ne change", () => {
    const sending = prev({ stage: "quote_sent", followupStatus: "sending" })
    expect(nextFollowupState(sending, { ...input, stage: "client" }, NOW).followupStatus).toBe("sending")
  })

  it("activée après le délai : partira à la passe suivante (jamais dans le passé)", () => {
    const s = nextFollowupState(prev({ stage: "quote_sent", quoteSentAt: new Date(NOW.getTime() - 20 * DAY) }), input, NOW)
    expect(s.followupDueAt?.getTime()).toBe(NOW.getTime())
  })

  it("décochée ou étape quittée : annulée", () => {
    const pending = prev({ stage: "quote_sent", followupStatus: "pending", quoteSentAt: NOW, followupDueAt: new Date(NOW.getTime() + DAY) })
    expect(nextFollowupState(pending, { ...input, followupEnabled: false }, NOW)).toMatchObject({ followupStatus: "cancelled", followupReason: "disabled" })
    expect(nextFollowupState(pending, { ...input, stage: "client" }, NOW)).toMatchObject({ followupStatus: "cancelled", followupReason: "stage_changed" })
  })
})

describe("e-mail de relance (règles CNIL entre professionnels)", () => {
  const mail = buildFollowupEmail({
    message: "Bonjour <b>Monsieur</b>,\n\nJe reviens vers vous.",
    companyName: "Atelier Julien",
    companyAddress: "3 rue Garibaldi, 69003 Lyon",
    replyTo: "julien@atelier.test",
    unsubscribeUrl: "https://app.test/api/prospects/unsubscribe?c=1&k=a%40b.fr&t=abc",
  })
  it("expéditeur identifié, origine de l'adresse, désinscription, texte échappé", () => {
    expect(mail.subject).toBe("Votre devis — Atelier Julien")
    expect(mail.html).toContain("Atelier Julien · 3 rue Garibaldi, 69003 Lyon · julien@atelier.test")
    expect(mail.html).toContain("a noté votre adresse professionnelle")
    expect(mail.html).toContain("Ne plus recevoir de messages de Atelier Julien")
    expect(mail.html).toContain("&lt;b&gt;Monsieur&lt;/b&gt;")
    expect(mail.html).not.toContain("<b>Monsieur</b>")
  })
  it("aucune mention d'outil ni de DetailFlow dans l'e-mail du detailer", () => {
    expect(mail.html).not.toMatch(/DetailFlow|Claude|IA\b|intelligence artificielle/i)
  })
  it("texte prérempli signé du nom de l'entreprise", () => {
    expect(defaultFollowupMessage("Atelier Julien")).toMatch(/devis[\s\S]*Atelier Julien$/)
  })
})

describe("conseils de terrain", () => {
  it("recopiés du fichier médias, sans perte", () => {
    let json: { approche: string[]; offre_pro: string[]; contrat_pro: string[]; particuliers: string[]; cibles_pro: { cible: string }[] } | null = null
    try {
      json = JSON.parse(readFileSync("docs/lots/L121-medias/conseils-prospection.json", "utf8"))
    } catch {
      json = null // dossier médias absent (jamais envoyé sur GitHub)
    }
    if (!json) return
    expect([...APPROCHE]).toEqual(json.approche)
    expect([...OFFRE_PRO]).toEqual(json.offre_pro)
    expect([...CONTRAT_PRO]).toEqual(json.contrat_pro)
    expect([...PARTICULIERS]).toEqual(json.particuliers)
    const cibles = new Set(Object.values(CIBLES_PRO).map((c) => c.cible))
    for (const c of json.cibles_pro.filter((x) => !/Concessions/.test(x.cible))) expect(cibles.has(c.cible), c.cible).toBe(true)
  })

  it("un conseil par étape, conforme à la fiche", () => {
    for (const s of PROSPECT_STAGES) expect(tipForStage(s, 0).length).toBeGreaterThan(10)
    expect(tipForStage("to_contact", 0)).toMatch(/Allez sur place/)
    expect(tipForStage("quote_sent", 0)).toMatch(/réactivité/)
    expect(particulierTip(0)).toMatch(/Votre avis compte/)
    expect(particulierTip(-7).length).toBeGreaterThan(0)
  })

  it("textes d'écran sans « lead », « pipeline » ni « CRM »", () => {
    const all = JSON.stringify([STAGE_LABELS, TARGETS, APPROCHE, OFFRE_PRO, CONTRAT_PRO, PARTICULIERS, CIBLES_PRO])
    expect(all).not.toMatch(/\blead|pipeline|\bCRM\b/i)
  })

  it("types de pros et rayons attendus", () => {
    expect(PROSPECT_TARGETS.map((t) => TARGETS[t].label)).toEqual(["Garages", "Revendeurs", "Loueurs", "Contrôle technique", "Vitrage", "Flottes", "VTC et taxis"])
    expect([...SEARCH_RADII]).toEqual([5, 10, 25, 50])
  })
})

describe("export CSV", () => {
  it("séparateur « ; », guillemets échappés, formules neutralisées", () => {
    const csv = prospectsToCsv([{ Nom: 'Garage "Le Bon"', Note: "=HYPERLINK(1)", Étape: "Contacté" }])
    const [head, line] = csv.split("\r\n")
    expect(head.startsWith("Nom;Type;SIRET")).toBe(true)
    expect(line).toContain('"Garage ""Le Bon"""')
    expect(line).toContain("'=HYPERLINK(1)")
  })
})

describe("branchements L121 dans les écrans existants", () => {
  const read = (p: string) => readFileSync(p, "utf8")
  it("Clients, Aujourd'hui et Analyse affichent les ajouts, derrière le droit", () => {
    expect(read("app/admin/(dashboard)/clients/page.tsx")).toMatch(/prospectsTabVisible[\s\S]*ClientsTabs/)
    const today = read("app/admin/(dashboard)/page.tsx")
    expect(today).toMatch(/pro_prospecting/)
    expect(today).toMatch(/listDueReminders\(companyId, data\.today\)/)
    expect(read("app/admin/(dashboard)/analyse/page.tsx")).toMatch(/Votre avis compte[\s\S]*particulierTip/)
  })
})
