import { describe, expect, it, vi } from "vitest"

/** L152 — offre personnelle : prix, un client / un jour / une utilisation, via le moteur promo existant. */
import { gapBlockReason } from "@/lib/flow/gaps/rules"
import type { Promotion } from "@/lib/booking/promotions/types"

describe("L152 — prix annonçable", () => {
  const live: Promotion = { id: 1, name: "Duo", priority: 0, active: true, stackable: false, stackableWithPromoCode: false, kind: "multi_services" as const, eligibleServiceIds: null, includeOptions: false, tiers: [{ minQuantity: 2, value: { type: "percent" as const, bps: 1000 } }] }
  const now = new Date("2026-12-07T10:00:00Z")
  const reason = (promotions: Promotion[], equivalences: unknown[] = []) =>
    gapBlockReason({ ok: true, promotions, equivalences }, now, "2026-12-09")

  it("promotion en cours ou règle d'équivalence : offres suspendues, avec la vraie raison", () => {
    expect(reason([live])).toContain("promotion automatique")
    expect(reason([], [{}])).toContain("équivalence")
    expect(gapBlockReason({ ok: false }, now, "2026-12-09")).toContain("Offres suspendues")
  })

  it("promotion terminée mais restée active : les offres partent", () => {
    expect(reason([{ ...live, endsAt: "2026-11-30T23:59:59+01:00" }])).toBeNull()
    expect(reason([])).toBeNull()
  })
})
type Row = Record<string, unknown>
const { table } = vi.hoisted(() => ({ table: [] as Row[] }))
vi.mock("server-only", () => ({}))
vi.mock("drizzle-orm", () => ({
  and: (...c: unknown[]) => c,
  eq: (col: string, val: unknown) => ({ col, val }),
  sql: () => ({}),
}))
vi.mock("@/lib/db/schema", () => ({ promoCodes: { companyId: "companyId", code: "code", id: "id" } }))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (conds: Array<{ col: string; val: unknown }>) => ({
          limit: async () => table.filter((r) => conds.every((c) => r[c.col] === c.val)).slice(0, 1),
        }),
      }),
    }),
  },
}))

import { validatePromoCode } from "@/lib/promo/service"
import { readFileSync } from "node:fs"
import { buildOffer, isGapOffDay } from "@/lib/flow/gaps/rules"

const line = (serviceId: number, priceCents: number) => ({
  uid: `u${serviceId}`,
  serviceId,
  serviceName: "S",
  vehicleTypeId: 10,
  vehicleTypeName: "Citadine",
  priceCents,
  durationMin: 60,
  options: [],
  lineTotalCents: priceCents,
  lineDurationMin: 60,
})
const quote = (serviceId: number, priceCents: number) => ({ lines: [line(serviceId, priceCents)], servicesCents: priceCents, optionsCents: 0 })
const personal = (over: Row = {}): Row => ({
  id: 5,
  companyId: 1,
  code: "BCDFGH2345",
  active: true,
  discountType: "fixed",
  discountValue: 1000,
  startsAt: null,
  endsAt: null,
  maxUses: 1,
  usageCount: 0,
  minOrderCents: null,
  rules: { serviceIds: [3], onlyDate: "2026-12-09", personal: true, contacts: ["julie@x.fr", "tel:33612345678"] },
  ...over,
})
const check = (over: Partial<Parameters<typeof validatePromoCode>[0]> = {}) =>
  validatePromoCode({ companyId: 1, code: "bcdfgh2345", quote: quote(3, 8900), date: "2026-12-09", contact: { email: "julie@x.fr", phone: "" }, ...over })

describe("L152 — prix de l'offre", () => {
  it("−10 € sur 89 € = 79 €", () => {
    expect(buildOffer({ priceCents: 8900, discountCents: 1000, maxCents: 1000 })).toEqual({ ok: true, discountCents: 1000, finalCents: 7900 })
  })
  it("−10 € sur 8 € = 0 €, jamais négatif", () => {
    expect(buildOffer({ priceCents: 800, discountCents: 1000, maxCents: 1000 })).toEqual({ ok: true, discountCents: 800, finalCents: 0 })
  })
  it("réduction supérieure au maximum autorisé : refusée", () => {
    expect(buildOffer({ priceCents: 8900, discountCents: 1500, maxCents: 1000 })).toEqual({ ok: false, reason: "over_max" })
  })
  it("valeurs invalides : refusées", () => {
    for (const bad of [{ priceCents: 0 }, { priceCents: 8900.5 }, { discountCents: 0 }, { discountCents: -1 }]) {
      expect(buildOffer({ priceCents: 8900, discountCents: 1000, maxCents: 1000, ...bad }).ok).toBe(false)
    }
  })
})

describe("L152 — code personnel dans le moteur promo", () => {
  it("valide : remise de 10 € sur la prestation visée, le bon jour", async () => {
    table.splice(0, table.length, personal())
    const r = await check()
    expect(r).toMatchObject({ valid: true, promoCodeId: 5, discountCents: 1000 })
  })

  it("prix 8 € : la remise est bornée à 8 € (total 0 €)", async () => {
    table.splice(0, table.length, personal())
    expect(await check({ quote: quote(3, 800) })).toMatchObject({ valid: true, discountCents: 800 })
  })

  it("mauvais jour refusé à la création de la réservation ; l'aperçu (sans date) n'est pas bloqué", async () => {
    table.splice(0, table.length, personal())
    expect(await check({ date: "2026-12-10" })).toEqual({ valid: false, reason: "wrong_date" })
    expect((await check({ date: undefined })).valid).toBe(true)
  })

  it("une seule utilisation : code déjà utilisé refusé", async () => {
    table.splice(0, table.length, personal({ usageCount: 1 }))
    expect(await check()).toEqual({ valid: false, reason: "max_uses" })
  })

  it("prestation ciblée : un autre service du panier n'est pas remisé", async () => {
    table.splice(0, table.length, personal())
    expect(await check({ quote: quote(4, 8900) })).toEqual({ valid: false, reason: "not_applicable_services" })
  })

  it("code désactivé ou expiré : refusé", async () => {
    table.splice(0, table.length, personal({ active: false }))
    expect(await check()).toEqual({ valid: false, reason: "inactive" })
    table.splice(0, table.length, personal({ endsAt: new Date("2026-12-09T22:59:00Z") }))
    expect(await check({ now: new Date("2026-12-10T08:00:00Z") })).toEqual({ valid: false, reason: "expired" })
  })

  it("un code sans onlyDate (promotion ordinaire) n'est pas concerné par la date", async () => {
    table.splice(0, table.length, personal({ rules: { serviceIds: [3] } }))
    expect((await check({ date: "2030-01-01" })).valid).toBe(true)
  })
})

describe("L152 — code lié au client destinataire", () => {
  it("un autre client ne peut pas utiliser le code (lien transféré), ni un contact absent", async () => {
    table.splice(0, table.length, personal())
    for (const contact of [{ email: "voisin@x.fr", phone: "07 11 22 33 44" }, { email: "", phone: "" }, undefined]) {
      expect(await check({ contact })).toEqual({ valid: false, reason: "wrong_customer" })
    }
  })
  it("le destinataire passe avec son e-mail OU son mobile, quelle que soit la saisie", async () => {
    table.splice(0, table.length, personal())
    expect((await check({ contact: { email: " Julie@X.fr ", phone: "" } })).valid).toBe(true)
    expect((await check({ contact: { email: "autre@x.fr", phone: "06 12 34 56 78" } })).valid).toBe(true)
  })
  it("code personnel sans destinataire enregistré : refusé à la création", async () => {
    table.splice(0, table.length, personal({ rules: { serviceIds: [3], personal: true } }))
    expect(await check()).toEqual({ valid: false, reason: "wrong_customer" })
  })
  it("le tenant B ne peut pas utiliser le code du tenant A", async () => {
    table.splice(0, table.length, personal())
    expect(await check({ companyId: 2 })).toEqual({ valid: false, reason: "not_found" })
  })
})

describe("L152 — mauvais jour", () => {
  const gap = { promo: "BCDFGH2345", date: "2026-12-09" }
  it("autre jour choisi : l'offre ne s'applique plus ; le bon jour ou un autre code ne sont pas touchés", () => {
    expect(isGapOffDay(gap, "BCDFGH2345", "2026-12-10")).toBe(true)
    expect(isGapOffDay(gap, "BCDFGH2345", "2026-12-09")).toBe(false)
    expect(isGapOffDay(gap, "BCDFGH2345", null)).toBe(false)
    expect(isGapOffDay(gap, "AUTRE", "2026-12-10")).toBe(false)
    expect(isGapOffDay({}, undefined, "2026-12-10")).toBe(false)
  })
  it("la création de la réservation transmet la date au moteur promo (refus serveur)", () => {
    const src = readFileSync("app/(site)/reservation/actions.ts", "utf8")
    expect(src).toMatch(/billedQuote\(base\) \},\s*date,\s*contact: customer,/)
  })
})
