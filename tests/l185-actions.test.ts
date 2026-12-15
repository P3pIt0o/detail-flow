import { beforeEach, describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

const h = vi.hoisted(() => ({
  tenantId: 1,
  role: "OWNER",
  featureOk: true,
  connected: true,
  paymentsEnabled: false,
  paymentMode: "deposit",
  ready: true,
  stored: null as string | null,
  booking: null as null | { id: number; companyId: number; status: string; depositCents: number },
  writes: [] as { table: string; set: Record<string, unknown>; params: unknown[] }[],
  raw: [] as { sql: string; params: unknown[] }[],
  emails: [] as unknown[],
}))

const params = (w: unknown) => new PgDialect().sqlToQuery(w as SQL).params

vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: h.tenantId }, role: h.role, isSuperAdmin: false }),
}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, f: string) => (f === "online_payments" ? h.featureOk : false),
  FEATURE_LOCKED_MESSAGE: "verrouillé",
}))
vi.mock("@/lib/payments/queries", () => ({
  getCompanyPaymentConfig: async () => ({
    stripeAccountId: h.connected ? "acct_test" : null,
    stripeChargesEnabled: h.connected,
    paymentsEnabled: h.paymentsEnabled,
    paymentMode: h.paymentMode,
  }),
  closeBookingGiftSessions: async () => {},
}))
vi.mock("@/lib/email/notifications", () => ({
  sendStatusChangeEmail: async (...a: unknown[]) => void h.emails.push(a),
}))
vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm")
  const db = {
    select: () => ({
      from: () => ({
        where: (w: unknown) => ({
          limit: async () => {
            const p = params(w)
            if (h.booking && p.includes(h.booking.id)) return p.includes(h.booking.companyId) ? [h.booking] : []
            return [{ id: 1 }]
          },
        }),
      }),
    }),
    update: (table: Parameters<typeof getTableName>[0]) => ({
      set: (set: Record<string, unknown>) => ({
        where: async (w: unknown) => void h.writes.push({ table: getTableName(table), set, params: params(w) }),
      }),
    }),
    insert: () => ({ values: async () => {} }),
    execute: async (q: SQL) => {
      const built = new PgDialect().sqlToQuery(q)
      h.raw.push(built)
      return { rows: built.sql.includes("information_schema") ? [{ ready: h.ready, row: { depositMode: h.stored } }] : [] }
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  }
  return { db }
})

import { saveDeposit, saveDepositChoice } from "@/app/admin/(dashboard)/parametres/actions"
import { markDepositReceived } from "@/app/admin/(dashboard)/actions"

const IBAN = "FR76 3000 6000 0112 3456 7890 189"
const base = {
  choice: "transfer" as const,
  depositType: "percent" as const,
  depositValue: 30,
  iban: IBAN,
  holder: "Atelier Martin",
  wero: "",
  delayHours: 48,
}
const companies = () => h.writes.filter((w) => w.table === "companies")
const columnWrites = () => h.raw.filter((q) => q.sql.startsWith("update settings"))

beforeEach(() => {
  Object.assign(h, {
    tenantId: 1,
    role: "OWNER",
    featureOk: true,
    connected: true,
    paymentsEnabled: false,
    paymentMode: "deposit",
    ready: true,
    stored: null,
    booking: null,
  })
  h.writes.length = 0
  h.raw.length = 0
  h.emails.length = 0
})

describe("L185 — enregistrer le choix d'acompte", () => {
  it("membre simple refusé, sans aucune écriture (ancien et nouvel enregistrement)", async () => {
    h.role = "EMPLOYEE"
    expect((await saveDepositChoice(base)).ok).toBe(false)
    expect((await saveDeposit({ depositType: "percent", depositValue: 30 })).ok).toBe(false)
    expect(h.writes).toHaveLength(0)
    expect(h.raw).toHaveLength(0)
  })
  it("l'entreprise B n'écrit que chez elle", async () => {
    h.tenantId = 2
    expect(await saveDepositChoice(base)).toEqual({ ok: true })
    expect(h.writes.length).toBeGreaterThan(0)
    for (const w of h.writes) expect(w.params).toEqual([2])
    for (const q of h.raw) {
      expect(q.sql).toContain('"companyId" =')
      expect(q.params.at(-1) === 2 || q.params.includes(2)).toBe(true)
      expect(q.params).not.toContain(1)
    }
  })
  it("virement : IBAN normalisé ; cartes cadeaux et abonnements restent actifs", async () => {
    h.paymentsEnabled = true
    h.paymentMode = "full"
    expect(await saveDepositChoice({ ...base, confirmLeaveFull: true })).toEqual({ ok: true })
    expect(columnWrites()[0].params).toContain("FR7630006000011234567890189")
    // `paymentsEnabled` commande aussi les cartes cadeaux et les abonnements : jamais touché.
    expect(companies()).toHaveLength(0)
  })
  it.each(["card", "transfer"] as const)(
    "paiement intégral actif : « %s » refusé sans confirmation, sans aucune écriture",
    async (choice) => {
      h.paymentsEnabled = true
      h.paymentMode = "full"
      const r = await saveDepositChoice({ ...base, choice })
      expect(r.ok).toBe(false)
      expect(r.error).toContain("Confirmez")
      expect(h.writes).toHaveLength(0)
      expect(columnWrites()).toHaveLength(0)
      expect(await saveDepositChoice({ ...base, choice, confirmLeaveFull: true })).toEqual({ ok: true })
    },
  )
  it.each([
    [{ iban: "FR76 0000" }, "IBAN"],
    [{ holder: " " }, "titulaire"],
    [{ depositValue: 0 }, "montant"],
    [{ depositValue: 101 }, "100"],
  ])("refusé : %o", async (over, word) => {
    const r = await saveDepositChoice({ ...base, ...over })
    expect(r.ok).toBe(false)
    expect(r.error).toContain(word)
    expect(h.writes).toHaveLength(0)
  })
  it("carte : refusée sans compte relié ou sans la formule", async () => {
    h.connected = false
    expect((await saveDepositChoice({ ...base, choice: "card" })).error).toContain("compte de paiement")
    h.connected = true
    h.featureOk = false
    expect((await saveDepositChoice({ ...base, choice: "card" })).error).toBe("verrouillé")
    expect(h.writes).toHaveLength(0)
  })
  it.each([
    ["full", "deposit"],
    ["none", "deposit"],
    ["choice", "choice"],
  ])("carte : mode %s → %s", async (before, after) => {
    h.paymentMode = before
    expect(await saveDepositChoice({ ...base, choice: "card" })).toEqual({ ok: true })
    expect(companies()[0].set).toMatchObject({ paymentsEnabled: true, paymentMode: after })
  })
  it.each(["deposit", "choice", "full"])("pas d'acompte (mode %s) : cartes cadeaux et abonnements restent actifs", async (mode) => {
    h.paymentsEnabled = true
    h.paymentMode = mode
    expect(await saveDepositChoice({ ...base, choice: "none", confirmLeaveFull: true })).toEqual({ ok: true })
    expect(companies()).toHaveLength(0)
  })
  it.each(["transfer", "none"] as const)(
    "« au choix » actif : « %s » retire le paiement de la totalité, confirmation exigée",
    async (choice) => {
      h.paymentsEnabled = true
      h.paymentMode = "choice"
      const r = await saveDepositChoice({ ...base, choice })
      expect(r.error).toContain("Confirmez")
      expect(h.writes).toHaveLength(0)
      expect(columnWrites()).toHaveLength(0)
      expect(await saveDepositChoice({ ...base, choice, confirmLeaveFull: true })).toEqual({ ok: true })
    },
  )
  it("« au choix » gardé par « Par carte » : rien à confirmer", async () => {
    h.paymentsEnabled = true
    h.paymentMode = "choice"
    expect(await saveDepositChoice({ ...base, choice: "card" })).toEqual({ ok: true })
  })
  it.each(["full", "choice"])("virement déjà enregistré (mode %s) : rien à reconfirmer", async (mode) => {
    h.paymentsEnabled = true
    h.paymentMode = mode
    h.stored = "transfer"
    expect(await saveDepositChoice(base)).toEqual({ ok: true })
  })
  it("sans migration : refus propre, rien n'est écrit", async () => {
    h.ready = false
    expect((await saveDepositChoice(base)).ok).toBe(false)
    expect(h.writes).toHaveLength(0)
  })
})

describe("L185 — « J'ai reçu l'acompte »", () => {
  const booking = { id: 900, companyId: 1, status: "pending_deposit", depositCents: 4500 }

  it("confirme la réservation, envoie l'e-mail et note la réception", async () => {
    h.booking = { ...booking }
    expect(await markDepositReceived(900)).toEqual({ ok: true })
    expect(h.writes[0].set).toMatchObject({ status: "confirmed" })
    expect(h.emails).toEqual([[900, "confirmed"]])
    expect(h.raw.at(-1)?.sql).toContain('"depositReceivedAt"')
    expect(h.raw.at(-1)?.params).toContain(1)
  })
  it("l'entreprise B ne marque pas la réservation de A", async () => {
    h.booking = { ...booking }
    h.tenantId = 2
    expect((await markDepositReceived(900)).ok).toBe(false)
    expect(h.writes).toHaveLength(0)
    expect(h.raw).toHaveLength(0)
    expect(h.emails).toHaveLength(0)
  })
  it("refusé hors attente d'acompte", async () => {
    h.booking = { ...booking, status: "cancelled" }
    expect((await markDepositReceived(900)).ok).toBe(false)
    h.booking = { ...booking, depositCents: 0 }
    expect((await markDepositReceived(900)).ok).toBe(false)
    expect(h.writes).toHaveLength(0)
  })
})
