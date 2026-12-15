import { describe, expect, it } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"
import {
  bookingPaymentMode,
  listLateDepositIds,
  readBookingDeposit,
  readDepositSettings,
  writeDepositReceived,
} from "@/lib/booking/deposit"

/** Faux exécuteur à deux entreprises : ne répond qu'avec les lignes de l'entreprise visée. */
function twoTenants() {
  const data: Record<number, { settings: Record<string, unknown>; booking: Record<string, unknown> }> = {
    1: { settings: { depositMode: "transfer", depositIban: "FR7630006000011234567890189" }, booking: { status: "pending" } },
    2: { settings: { depositMode: "card" }, booking: { status: "received" } },
  }
  const writes: { companyId: number }[] = []
  return {
    writes,
    execute: async (q: SQL) => {
      const { sql: text, params } = new PgDialect().sqlToQuery(q)
      const companyId = params.find((p) => p === 1 || p === 2) as number | undefined
      if (!text.includes('"companyId" =') || companyId === undefined) return { rows: [] }
      if (text.trim().startsWith("update")) {
        writes.push({ companyId })
        return { rows: [] }
      }
      const t = data[companyId]
      if (text.includes("information_schema")) return { rows: [{ ready: true, row: t.settings }] }
      if (text.includes("depositStatus")) return { rows: [t.booking] }
      return { rows: [] }
    },
  }
}

describe("L185 correction 1 — échec fermé", () => {
  const broken = {
    execute: async () => {
      throw new Error("base indisponible")
    },
  }
  it("lecture impossible : aucun paiement par carte, quel que soit le mode configuré", async () => {
    for (const mode of ["deposit", "full", "choice"] as const) {
      expect(await bookingPaymentMode(broken, 1, mode)).toBe("none")
    }
  })
  it("mode déjà « none » : inchangé", async () => {
    expect(await bookingPaymentMode(broken, 1, "none")).toBe("none")
  })
  it("migration absente (pas une erreur) : le mode configuré est conservé", async () => {
    const db = { execute: async () => ({ rows: [{ ready: false, row: null }] }) }
    expect(await bookingPaymentMode(db, 1, "deposit")).toBe("deposit")
  })
  it("virement enregistré : pas de carte ; carte enregistrée : mode conservé", async () => {
    const db = twoTenants()
    expect(await bookingPaymentMode(db, 1, "deposit")).toBe("none")
    expect(await bookingPaymentMode(db, 2, "deposit")).toBe("deposit")
  })
})

describe("L185 correction 1 — le tenant B ne voit ni ne modifie les données du tenant A", () => {
  it("réglages et IBAN : chacun ne lit que les siens", async () => {
    const db = twoTenants()
    expect((await readDepositSettings(db, 1)).iban).toBe("FR7630006000011234567890189")
    expect((await readDepositSettings(db, 2)).iban).toBe("")
    expect((await readDepositSettings(db, 3)).mode).toBeNull()
  })
  it("réservation : un autre tenant n'obtient rien", async () => {
    const db = twoTenants()
    expect((await readBookingDeposit(db, 1, 900)).status).toBe("pending")
    expect((await readBookingDeposit(db, 3, 900)).status).toBeNull()
    expect(await listLateDepositIds(db, 3, new Date())).toEqual([])
  })
  it("écriture : seule l'entreprise visée est touchée", async () => {
    const db = twoTenants()
    await writeDepositReceived(db, 2, 900, new Date())
    expect(db.writes).toEqual([{ companyId: 2 }])
  })
})
