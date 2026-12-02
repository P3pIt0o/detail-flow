import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  CAMPAIGN_CLICK_THRESHOLD,
  CAMPAIGN_MAX_MONEY_CENTS,
  adTextTemplates,
  buildCampaignWeeks,
  campaignAdvice,
  campaignCodeFromBytes,
  campaignLink,
  costPerBookingCents,
  countsAsCampaignBooking,
  formatEuros,
  isCampaignCode,
  parseEurosToCents,
  parseZone,
  readCampaignCode,
  safeAccent,
  weeklyAdvice,
  weekIndexOf,
  weekRange,
  zoneLabel,
} from "@/lib/campaigns/model"
import { FEATURE_REGISTRY, PLAN_MATRIX } from "@/lib/licensing/registry"
import { resolveFeature, type LicenseContext } from "@/lib/licensing/resolver"
import type { LicensePlan } from "@/lib/licensing/types"
import { COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { LANDING_FAQ } from "@/components/marketing/v4/faq-data"
import { buildPlusGroups } from "@/lib/admin/nav"
import { NAV_ICONS } from "@/components/admin/nav-icons"

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const NOW = new Date("2026-11-29T10:00:00Z")
const ctx = (plan: LicensePlan | null): LicenseContext => ({ plan, generation: plan == null ? null : "LIFETIME_V1", overrides: [] })

describe("L100 — droit ad_campaigns (D1)", () => {
  it("FREE, ESSENTIAL et PRO n'ont pas le droit ; BUSINESS, ENTERPRISE, FOUNDER et compte hérité l'ont", () => {
    expect(resolveFeature(ctx("FREE"), "ad_campaigns", NOW)).toBe(false)
    expect(resolveFeature(ctx("ESSENTIAL"), "ad_campaigns", NOW)).toBe(false)
    expect(resolveFeature(ctx("PRO"), "ad_campaigns", NOW)).toBe(false)
    expect(resolveFeature(ctx("BUSINESS"), "ad_campaigns", NOW)).toBe(true)
    expect(resolveFeature(ctx("ENTERPRISE"), "ad_campaigns", NOW)).toBe(true)
    expect(resolveFeature(ctx("FOUNDER"), "ad_campaigns", NOW)).toBe(true)
    expect(resolveFeature(ctx(null), "ad_campaigns", NOW)).toBe(true)
  })

  it("aucun autre droit modifié pour PRO et FREE", () => {
    expect(PLAN_MATRIX.PRO.features.leads_crm).toBe(false)
    expect(PLAN_MATRIX.FREE.features.ad_campaigns).toBe(false)
    expect(FEATURE_REGISTRY.ad_campaigns.label).toBe("Campagnes pub")
  })
})

describe("L100 — offres (D11)", () => {
  const perf = COMMERCIAL_PLANS.find((p) => p.id === "ultime")!
  it("Performance : « Campagnes pub » inclus, « Marketing avancé » retiré des « Prochainement »", () => {
    expect(perf.highlights.at(-1)).toBe("Campagnes pub")
    expect(perf.includedFeatures).toContain("ad_campaigns")
    expect(perf.upcomingFeatures).toEqual(["Automatisations avancées", "Campagnes et relances clients", "Domaine personnalisé"])
    for (const k of perf.includedFeatures) expect(PLAN_MATRIX.BUSINESS.features[k], k).toBe(true)
  })

  it("Indépendant et Équipe inchangés ; plus aucune mention « Marketing avancé »", () => {
    const pro = COMMERCIAL_PLANS.find((p) => p.id === "pro")!
    const team = COMMERCIAL_PLANS.find((p) => p.id === "entreprise")!
    expect(pro.includedFeatures).not.toContain("ad_campaigns")
    expect(team.includedFeatures).toEqual([])
    expect(JSON.stringify(COMMERCIAL_PLANS) + JSON.stringify(LANDING_FAQ)).not.toContain("Marketing avancé")
  })
})

describe("L100 — argent en centimes entiers", () => {
  it("saisies valides", () => {
    expect(parseEurosToCents("45")).toBe(4500)
    expect(parseEurosToCents("45,5")).toBe(4550)
    expect(parseEurosToCents("45.05")).toBe(4505)
    expect(parseEurosToCents(" 70 € ")).toBe(7000)
    expect(parseEurosToCents("0")).toBe(0)
    expect(parseEurosToCents(12)).toBe(1200)
  })

  it("négatif, non entier en centimes, texte, démesuré : refusés", () => {
    for (const bad of ["-5", "45,555", "abc", "", "1e3", "100001", null, undefined, Number.NaN, {}, "45,5,5"]) {
      expect(parseEurosToCents(bad), String(bad)).toBeNull()
    }
    expect(parseEurosToCents(String(CAMPAIGN_MAX_MONEY_CENTS / 100))).toBe(CAMPAIGN_MAX_MONEY_CENTS)
  })

  it("format et coût d'une réservation", () => {
    expect(formatEuros(7900)).toBe("79 €")
    expect(formatEuros(2333)).toBe("23,33 €")
    expect(costPerBookingCents(7000, 3)).toBe(2333)
    expect(costPerBookingCents(7000, 0)).toBeNull()
    expect(costPerBookingCents(null, 2)).toBeNull()
    expect(Number.isInteger(costPerBookingCents(1000, 3))).toBe(true)
  })
})

describe("L100 — conseil de la semaine (D4)", () => {
  const margin = 4500
  const w = (spendCents: number | null, clicks: number, bookings: number) => ({ spendCents, clicks, bookings })

  it("budget non saisi → le demander", () => {
    expect(campaignAdvice(w(null, 100, 3), null, margin).kind).toBe("ask_budget")
  })

  it("0 réservation : 29 clics → visuel ; 30 clics → page", () => {
    expect(CAMPAIGN_CLICK_THRESHOLD).toBe(30)
    expect(campaignAdvice(w(5000, 29, 0), null, margin).kind).toBe("change_visual")
    expect(campaignAdvice(w(5000, 30, 0), null, margin).kind).toBe("review_page")
  })

  it("aucun chiffre de clics affiché : conseils sans nombre, page sans compteur de clics", () => {
    for (const clicks of [0, 29, 30, 500]) {
      expect(campaignAdvice(w(5000, clicks, 0), null, margin).text).not.toMatch(/\d/)
    }
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/campagnes/[id]/page.tsx"), "utf8")
    expect(page).not.toMatch(/ouvertures|\.clicks/)
  })

  it("coût égal à la marge → continuer (jamais augmenter)", () => {
    expect(campaignAdvice(w(9000, 50, 2), w(4000, 40, 1), margin).kind).toBe("continue")
  })

  it("coût sous la marge une seule semaine → continuer ; deux semaines de suite → augmenter par paliers", () => {
    expect(campaignAdvice(w(7000, 64, 3), null, margin).kind).toBe("continue")
    expect(campaignAdvice(w(7000, 64, 3), w(9000, 41, 2), margin).kind).toBe("continue") // semaine 1 = marge pile
    const adv = campaignAdvice(w(7000, 64, 3), w(7000, 41, 2), margin)
    expect(adv.kind).toBe("increase")
    expect(adv.text).toBe("Votre coût est sous votre marge (45 €) deux semaines de suite : augmentez le budget par paliers.")
    expect(adv.text).not.toMatch(/%/)
  })

  it("coût au-dessus de la marge → couper et changer une seule chose", () => {
    expect(campaignAdvice(w(9001, 50, 2), null, margin).kind).toBe("cut")
  })

  it("0 dépense avec réservations → coût 0, sous la marge", () => {
    expect(campaignAdvice(w(0, 10, 1), null, margin).kind).toBe("continue")
    expect(campaignAdvice(w(0, 10, 1), w(0, 5, 1), margin).kind).toBe("increase")
  })
})

describe("L100 — conseil seulement sur des semaines terminées (correctif revue)", () => {
  const margin = 4500
  const wk = (week: number, spendCents: number | null, clicks: number, bookings: number) => {
    const { start, end } = weekRange("2026-01-12", week)
    return { week, start, end, spendCents, clicks, bookings, costCents: costPerBookingCents(spendCents, bookings) }
  }

  it("semaine 1 en cours : aucun conseil, date de disponibilité affichée (même avec un coût au-dessus de la marge)", () => {
    const adv = weeklyAdvice([wk(1, 7000, 3, 1)], margin)
    expect(adv.kind).toBe("wait")
    expect(adv.week).toBeNull()
    expect(adv.text).toBe("Conseil disponible le 19/01, après une semaine complète de mesure.")
  })

  it("semaine 2 en cours : le conseil porte sur la semaine 1 terminée, la semaine en cours (partielle) est ignorée", () => {
    const adv = weeklyAdvice([wk(1, 7000, 41, 2), wk(2, 9900, 3, 0)], margin)
    expect(adv).toMatchObject({ kind: "continue", week: 1 })
  })

  it("« augmenter » exige deux semaines terminées sous la marge, toutes deux avec un budget saisi", () => {
    expect(weeklyAdvice([wk(1, 7000, 41, 2), wk(2, 7000, 64, 3), wk(3, null, 5, 0)], margin)).toMatchObject({
      kind: "increase",
      week: 2,
    })
    expect(weeklyAdvice([wk(1, null, 41, 2), wk(2, 7000, 64, 3), wk(3, null, 5, 0)], margin).kind).toBe("continue")
  })

  it("semaine terminée sans budget saisi → le demander", () => {
    expect(weeklyAdvice([wk(1, null, 41, 2), wk(2, 7000, 3, 1)], margin)).toMatchObject({ kind: "ask_budget", week: 1 })
  })
})

describe("L100 — semaines et réservations comptées (D5)", () => {
  it("semaine n à partir du jour de lancement", () => {
    expect(weekIndexOf("2026-01-12", "2026-01-11")).toBe(0)
    expect(weekIndexOf("2026-01-12", "2026-01-12")).toBe(1)
    expect(weekIndexOf("2026-01-12", "2026-01-18")).toBe(1)
    expect(weekIndexOf("2026-01-12", "2026-01-19")).toBe(2)
    expect(weekRange("2026-01-12", 2)).toEqual({ start: "2026-01-19", end: "2026-01-25" })
  })

  it("ni annulée ni en attente d'acompte", () => {
    expect(countsAsCampaignBooking("confirmed")).toBe(true)
    expect(countsAsCampaignBooking("completed")).toBe(true)
    expect(countsAsCampaignBooking("cancelled")).toBe(false)
    expect(countsAsCampaignBooking("pending_deposit")).toBe(false)
  })

  it("regroupement par semaine : clics, budget du 1er jour, réservations", () => {
    const weeks = buildCampaignWeeks({
      launchYmd: "2026-01-12",
      todayYmd: "2026-01-20",
      days: [
        { day: "2026-01-12", clicks: 20, weekSpendCents: 7000 },
        { day: "2026-01-15", clicks: 21, weekSpendCents: null },
        { day: "2026-01-19", clicks: 64, weekSpendCents: 7000 },
        { day: "2026-01-10", clicks: 99, weekSpendCents: null },
      ],
      bookingDays: ["2026-01-13", "2026-01-14", "2026-01-19", "2026-01-20", "2026-01-20"],
    })
    expect(weeks.map((w) => [w.week, w.clicks, w.bookings, w.spendCents, w.costCents])).toEqual([
      [1, 41, 2, 7000, 3500],
      [2, 64, 3, 7000, 2333],
    ])
  })
})

describe("L100 — lien suivi, code, zone, textes", () => {
  it("domaine personnalisé et ?tenant=", () => {
    expect(campaignLink("https://www.cleanyzer.fr/reservation", "df-k7m2abcd")).toBe(
      "https://www.cleanyzer.fr/reservation?utm_source=meta&utm_medium=paid&utm_campaign=df-k7m2abcd",
    )
    expect(campaignLink("https://www.detailflow.fr/reservation?tenant=demo", "df-k7m2abcd")).toBe(
      "https://www.detailflow.fr/reservation?tenant=demo&utm_source=meta&utm_medium=paid&utm_campaign=df-k7m2abcd",
    )
  })

  it("code : forme stricte, tout le reste ignoré", () => {
    const code = campaignCodeFromBytes(new Uint8Array([0, 1, 2, 3, 40, 50, 60, 255]))
    expect(isCampaignCode(code)).toBe(true)
    expect(readCampaignCode(" DF-ABCDEF12 ")).toBe("df-abcdef12")
    for (const bad of ["x", "df-", "df-abc", "df-abcdef12'; drop", 42, null, "df-" + "a".repeat(13)]) expect(readCampaignCode(bad)).toBeNull()
  })

  it("zone : rayon ou communes, bornes", () => {
    expect(parseZone({ mode: "radius", radiusKm: 10, center: "Annecy" })).toEqual({ mode: "radius", radiusKm: 10, center: "Annecy" })
    expect(parseZone({ mode: "radius", radiusKm: 0, center: "Annecy" })).toBeNull()
    expect(parseZone({ mode: "radius", radiusKm: 10.5, center: "Annecy" })).toBeNull()
    expect(parseZone({ mode: "radius", radiusKm: 10, center: "  " })).toBeNull()
    expect(parseZone({ mode: "communes", communes: "Annecy, Seynod" })).toEqual({ mode: "communes", communes: "Annecy, Seynod" })
    expect(parseZone({ mode: "autre" })).toBeNull()
    expect(zoneLabel({ mode: "radius", radiusKm: 10, center: "Annecy" })).toBe("10 km autour d'Annecy")
    expect(zoneLabel({ mode: "radius", radiusKm: 15, center: "Lyon" })).toBe("15 km autour de Lyon")
    expect(zoneLabel({ mode: "radius", radiusKm: 15, center: "Évian" })).toBe("15 km autour d'Évian")
  })

  it("3 modèles « quoi, où, action » avec le prix « dès »", () => {
    const t = adTextTemplates({ serviceName: "Lavage Premium", fromPriceCents: 7900, zone: { mode: "radius", radiusKm: 10, center: "Annecy" } })
    expect(t).toHaveLength(3)
    expect(t).toEqual([
      "Lavage Premium à 10 km autour d'Annecy, dès 79 €. Réservez votre créneau en ligne.",
      "Votre voiture mérite mieux. Lavage Premium à 10 km autour d'Annecy, dès 79 €. Choisissez votre date.",
      "Vous êtes à 10 km autour d'Annecy ? Lavage Premium dès 79 €. Réservez en ligne.",
    ])
  })

  it("couleur de page : seulement un hexadécimal sûr", () => {
    expect(safeAccent("#112233")).toBe("#112233")
    expect(safeAccent("red;background:url(x)")).toBe("#0b5cff")
    expect(safeAccent(null)).toBe("#0b5cff")
  })
})

describe("L100 — navigation et suivi sans traceur (D6)", () => {
  it("« Campagnes pub » dans « Me faire connaître », avec son icône", () => {
    const groups = buildPlusGroups({ intent: "public_page", customSiteKey: null })
    const g = groups.find((x) => x.id === "connaitre")!
    expect(g.items.at(-1)).toMatchObject({ href: "/admin/campagnes", label: "Campagnes pub", icon: "campaigns" })
    expect(NAV_ICONS.campaigns).toBeDefined()
  })

  it("le code est lu dans l'adresse, jamais écrit en cookie ni en stockage", () => {
    const tracker = read("components/site/site-tracker.tsx")
    expect(tracker).toContain('get("utm_campaign")')
    expect(tracker).not.toMatch(/setItem\([^)]*campaign|document\.cookie/)
    for (const f of ["components/booking-v2/booking-v2.tsx", "components/booking/booking-wizard.tsx"]) {
      const src = read(f)
      expect(src).toContain('campaignCode: searchParams.get("utm_campaign") ?? undefined')
      expect(src).not.toMatch(/localStorage\.setItem\([^)]*campaign/i)
    }
  })

  it("réservation : attribution non bloquante, après la création", () => {
    const src = read("app/(site)/reservation/actions.ts")
    expect(src).toMatch(/recordCampaignBooking\(companyId, result\.id, input\.campaignCode\)\.catch\(/)
    expect(src.indexOf("recordCampaignBooking(companyId")).toBeGreaterThan(src.indexOf("db.transaction"))
  })
})
