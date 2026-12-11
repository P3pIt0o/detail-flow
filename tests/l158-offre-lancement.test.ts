import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import {
  buildLaunchOfferView,
  computeYearlySavingCents,
  filterLaunchHighlights,
  formatLaunchDeadline,
  shouldShowLaunchOffer,
  splitCountdown,
} from "@/lib/billing/launch-offer"
import { dismissLaunchOffer, isLaunchOfferDismissed } from "@/lib/billing/launch-offer-store"
import {
  ALL_IN_MONTHLY_PRICE_CENTS,
  ALL_IN_PLAN,
  ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
  ALL_IN_YEARLY_PRICE_CENTS,
  LAUNCH_PRICE_ENDS_AT,
} from "@/lib/pricing/plans"

const base = {
  now: new Date("2026-12-07T10:00:00Z"),
  singleOffer: true,
  isMember: true,
  hasSubscription: false,
  dismissed: false,
}

describe("L158 — éligibilité", () => {
  it("affichée : non abonné, lancement, jamais fermée", () => {
    expect(shouldShowLaunchOffer(base)).toBe(true)
  })
  it("jamais si abonné", () => {
    expect(shouldShowLaunchOffer({ ...base, hasSubscription: true })).toBe(false)
  })
  it("jamais à partir de LAUNCH_PRICE_ENDS_AT (cas limite à la milliseconde)", () => {
    const end = LAUNCH_PRICE_ENDS_AT.getTime()
    expect(shouldShowLaunchOffer({ ...base, now: new Date(end - 1) })).toBe(true)
    expect(shouldShowLaunchOffer({ ...base, now: new Date(end) })).toBe(false)
    expect(shouldShowLaunchOffer({ ...base, now: new Date(end + 1) })).toBe(false)
  })
  it("jamais si déjà fermée, si OFFRE_UNIQUE faux, ou si non membre", () => {
    expect(shouldShowLaunchOffer({ ...base, dismissed: true })).toBe(false)
    expect(shouldShowLaunchOffer({ ...base, singleOffer: false })).toBe(false)
    expect(shouldShowLaunchOffer({ ...base, isMember: false })).toBe(false)
  })
})

describe("L158 — montants dérivés de plans.ts", () => {
  const view = buildLaunchOfferView({
    monthlyCents: ALL_IN_MONTHLY_PRICE_CENTS,
    yearlyCents: ALL_IN_YEARLY_PRICE_CENTS,
    yearlyAvailable: true,
  })
  it("prix, remise et économie viennent des constantes", () => {
    expect(view.regularMonthlyCents).toBe(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS)
    expect(view.monthlyDiscountCents).toBe(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS - ALL_IN_MONTHLY_PRICE_CENTS)
    expect(view.yearlySavingCents).toBe((ALL_IN_REGULAR_MONTHLY_PRICE_CENTS - ALL_IN_MONTHLY_PRICE_CENTS) * 12)
    expect(view.endsAtMs).toBe(LAUNCH_PRICE_ENDS_AT.getTime())
  })
  it("un autre prix d'entrée change l'affichage (rien en dur)", () => {
    const v = buildLaunchOfferView({ monthlyCents: 4000, yearlyCents: 40000, yearlyAvailable: true })
    expect(v.monthlyLabel).toBe("40 €")
    expect(v.monthlyDiscountCents).toBe(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS - 4000)
  })
  it("économie masquée si ≤ 0", () => {
    expect(computeYearlySavingCents(4900, 4900)).toBeNull()
    expect(computeYearlySavingCents(4900, 5000)).toBeNull()
    expect(computeYearlySavingCents(4900, 3900)).toBe(12000)
    const v = buildLaunchOfferView({ monthlyCents: ALL_IN_REGULAR_MONTHLY_PRICE_CENTS, yearlyCents: 1, yearlyAvailable: false })
    expect(v.yearlySavingCents).toBeNull()
    expect(v.monthlyDiscountCents).toBeNull()
  })
  it("annuel non configuré : drapeau faux transmis", () => {
    expect(buildLaunchOfferView({ monthlyCents: 3900, yearlyCents: 39000, yearlyAvailable: false }).yearlyAvailable).toBe(false)
  })
  it("ligne SMS à 0 et « 0 % de commission » retirées, le reste conservé", () => {
    expect(filterLaunchHighlights(["Rappels SMS : 0 offerts par mois", "Agenda"])).toEqual(["Agenda"])
    expect(filterLaunchHighlights(["Rappels SMS : 30 offerts par mois"])).toHaveLength(1)
    expect(filterLaunchHighlights(["Abonnements clients illimités, 0 % de commission", "Paiements : 2 % de commission"])).toEqual([
      "Paiements : 2 % de commission",
    ])
    expect(view.highlights.every((h) => !/0 % de commission/.test(h))).toBe(true)
    expect(view.highlights.length).toBeGreaterThan(0)
    expect(view.highlights.length).toBeLessThanOrEqual(ALL_IN_PLAN.highlights.length)
  })
  it("date limite formatée à l'heure de Paris", () => {
    expect(formatLaunchDeadline()).toBe("31 janvier 2027 à 23 h 59")
  })
  it("compte à rebours jamais négatif", () => {
    expect(splitCountdown(-5)).toEqual({ days: 0, hours: 0, minutes: 0 })
    expect(splitCountdown((2 * 1440 + 3 * 60 + 4) * 60_000)).toEqual({ days: 2, hours: 3, minutes: 4 })
  })
  it("aucun montant en dur dans la logique ni le composant", () => {
    for (const f of ["lib/billing/launch-offer.ts", "components/admin/launch-offer-dialog.tsx"]) {
      const src = readFileSync(f, "utf8")
      expect(src, f).not.toMatch(/\b(39|49|390|490)\s*(€|euros?)/)
      expect(src, f).not.toMatch(/31 janvier/)
    }
  })
})

/** Faux Postgres : table (companyId, userId) filtrée comme le SQL réel. */
function fakeDb(opts: { missingTable?: boolean } = {}) {
  const rows = new Set<string>()
  const query = vi.fn(async (sql: string, params: unknown[]) => {
    if (opts.missingTable) throw Object.assign(new Error("relation does not exist"), { code: "42P01" })
    const [companyId, userId] = params as [number, string]
    const key = `${companyId}|${userId}`
    if (sql.startsWith("SELECT")) return { rows: rows.has(key) ? [{ "?column?": 1 }] : [] }
    rows.add(key)
    return { rows: [] }
  })
  return { query, rows }
}

describe("L158 — fermeture mémorisée", () => {
  it("ne revient pas (autre session), idempotente", async () => {
    const db = fakeDb()
    expect(await isLaunchOfferDismissed(1, "u1", db as never)).toBe(false)
    expect(await dismissLaunchOffer(1, "u1", db as never)).toBe(true)
    expect(await dismissLaunchOffer(1, "u1", db as never)).toBe(true)
    expect(db.rows.size).toBe(1)
    expect(await isLaunchOfferDismissed(1, "u1", db as never)).toBe(true)
  })
  it("tenant B ne lit ni n'écrit la fermeture du tenant A ; un autre utilisateur la voit encore", async () => {
    const db = fakeDb()
    await dismissLaunchOffer(1, "u1", db as never)
    expect(await isLaunchOfferDismissed(2, "u1", db as never)).toBe(false)
    expect(await isLaunchOfferDismissed(1, "u2", db as never)).toBe(false)
    await dismissLaunchOffer(2, "u1", db as never)
    expect([...db.rows].sort()).toEqual(["1|u1", "2|u1"])
  })
  it("toutes les requêtes filtrent par companyId ET userId", () => {
    const src = readFileSync("lib/billing/launch-offer-store.ts", "utf8")
    expect(src).toMatch(/"companyId" = \$1 AND "userId" = \$2/)
    expect(src).toMatch(/ON CONFLICT \("companyId", "userId"\) DO NOTHING/)
  })
  it("table absente : lecture → considérée fermée (pas d'affichage), écriture → false, sans exception", async () => {
    const db = fakeDb({ missingTable: true })
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await isLaunchOfferDismissed(1, "u1", db as never)).toBe(true)
    expect(await dismissLaunchOffer(1, "u1", db as never)).toBe(false)
    log.mockRestore()
  })
  it("l'action serveur n'accepte aucun argument navigateur", () => {
    const src = readFileSync("app/admin/(dashboard)/launch-offer-actions.ts", "utf8")
    expect(src).toMatch(/dismissLaunchOfferAction\(\)/)
    expect(src).toMatch(/requireCompanyMember\(\)/)
    expect(src).toMatch(/member\.tenant\.id, member\.user\.id/)
  })
})

describe("L158 — migration", () => {
  const sql = readFileSync("scripts/l158-offre-lancement-migration.sql", "utf8")
  it("additive et idempotente", () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS "launch_offer_dismissals"/)
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS/)
    expect(sql.replace(/^--.*$/gm, "")).not.toMatch(/\b(DROP|RENAME|ALTER\s+COLUMN)\b/i)
  })
})
