import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"
import {
  depositDueAt,
  formatDueAt,
  formatIban,
  isDepositLate,
  isValidIban,
  listLateDepositIds,
  loadTransferInstructions,
  readBookingDeposit,
  readDepositSettings,
  resolveDepositChoice,
  startTransferDeposit,
  writeDepositReceived,
} from "@/lib/booking/deposit"
import { computeDeposit } from "@/lib/booking/pricing"
import { clientConfirmationEmail, type BookingEmailData } from "@/lib/email/templates"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const IBAN = "FR7630006000011234567890189"

/** Faux exécuteur SQL : note chaque requête et répond avec les lignes prévues. */
function fake(...answers: unknown[][]) {
  const queries: { sql: string; params: unknown[] }[] = []
  return {
    queries,
    execute: async (q: SQL) => {
      queries.push(new PgDialect().sqlToQuery(q))
      return { rows: answers.shift() ?? [] }
    },
  }
}

describe("L185 — reprise de l'existant", () => {
  const base = {
    stored: null,
    depositType: "percent",
    depositValue: 30,
    methods: "",
    connected: false,
    collectingDepositOnline: false,
  } as const

  it("aucun acompte", () => {
    expect(resolveDepositChoice({ ...base, depositType: "none" })).toBe("none")
    expect(resolveDepositChoice({ ...base, depositValue: 0 })).toBe("none")
  })
  it("déjà encaissé en ligne : « Par carte », même sans la case cochée", () => {
    expect(resolveDepositChoice({ ...base, collectingDepositOnline: true })).toBe("card")
    // Un choix « virement » enregistré prime : le paiement en ligne reste actif pour le reste.
    expect(resolveDepositChoice({ ...base, collectingDepositOnline: true, stored: "transfer" })).toBe("transfer")
  })
  it("case « paiement en ligne » et compte relié : « Par carte »", () => {
    expect(resolveDepositChoice({ ...base, methods: "transfer,stripe", connected: true })).toBe("card")
    expect(resolveDepositChoice({ ...base, methods: "stripe" })).toBe("transfer")
  })
  it("sinon virement ou Wero ; le choix enregistré prime", () => {
    expect(resolveDepositChoice({ ...base, methods: "wero" })).toBe("transfer")
    expect(resolveDepositChoice({ ...base, stored: "none" })).toBe("none")
  })
})

describe("L185 — IBAN", () => {
  it.each([IBAN, "fr76 3000 6000 0112 3456 7890 189", "BE68539007547034", "CH9300762011623852957"])(
    "valide : %s",
    (v) => expect(isValidIban(v)).toBe(true),
  )
  it.each(["", "FR7630006000011234567890188", "FR763000600001123456789018", "bonjour", "FR76 <script>"])(
    "refusé : %s",
    (v) => expect(isValidIban(v)).toBe(false),
  )
  it("affiché par groupes de quatre", () => {
    expect(formatIban(IBAN)).toBe("FR76 3000 6000 0112 3456 7890 189")
  })
})

describe("L185 — montant en centimes", () => {
  const percent = (v: number, total: number) =>
    computeDeposit(total, { depositType: "percent", depositValue: v } as Parameters<typeof computeDeposit>[1])
  it("0 %, 100 %, montants impairs", () => {
    expect(percent(0, 15000)).toBe(0)
    expect(percent(100, 12345)).toBe(12345)
    expect(percent(30, 9999)).toBe(3000)
    expect(percent(33, 101)).toBe(33)
    expect(percent(50, 1)).toBe(1)
  })
})

describe("L185 — date limite et retard", () => {
  const now = new Date("2026-12-13T13:30:00Z")
  it("24, 48, 72 h ; 48 h si valeur inconnue", () => {
    expect(depositDueAt(now, 24).toISOString()).toBe("2026-12-14T13:30:00.000Z")
    expect(depositDueAt(now, 72).toISOString()).toBe("2026-12-16T13:30:00.000Z")
    expect(depositDueAt(now, 5).toISOString()).toBe("2026-12-15T13:30:00.000Z")
  })
  it("date écrite dans le fuseau de l'entreprise", () => {
    expect(formatDueAt(new Date("2026-12-15T13:30:00Z"), "Europe/Paris")).toBe("mardi 15 décembre à 14 h 30")
  })
  it("fiche admin : sans le jour de la semaine, comme sur la maquette", () => {
    const due = new Date("2026-12-15T13:30:00Z")
    expect(formatDueAt(due, "Europe/Paris", { weekday: false })).toBe("15 décembre à 14 h 30")
  })
  it("retard : seulement en attente, date passée, non reçu", () => {
    const dueAt = new Date("2026-12-12T00:00:00Z")
    expect(isDepositLate({ status: "pending_deposit", depositStatus: "pending", dueAt }, now)).toBe(true)
    expect(isDepositLate({ status: "confirmed", depositStatus: "pending", dueAt }, now)).toBe(false)
    expect(isDepositLate({ status: "pending_deposit", depositStatus: "received", dueAt }, now)).toBe(false)
    expect(isDepositLate({ status: "pending_deposit", depositStatus: null, dueAt: null }, now)).toBe(false)
  })
})

describe("L185 — chaque lecture et écriture reste chez l'entreprise", () => {
  const ROW = { depositMode: "transfer", depositIban: IBAN, depositAccountHolder: "Atelier B", depositDelayHours: 24 }
  const scoped = (q: { sql: string; params: unknown[] }) => {
    expect(q.sql).toContain('"companyId" =')
    expect(q.params).toContain(2)
    expect(q.params).not.toContain(1)
  }

  it("lectures", async () => {
    for (const run of [
      (db: ReturnType<typeof fake>) => readDepositSettings(db, 2),
      (db: ReturnType<typeof fake>) => readBookingDeposit(db, 2, 900),
      (db: ReturnType<typeof fake>) => listLateDepositIds(db, 2, new Date()),
    ]) {
      const db = fake()
      await run(db)
      scoped(db.queries[0])
    }
  })

  it("écritures : la réservation est visée avec l'entreprise", async () => {
    const received = fake()
    await writeDepositReceived(received, 2, 900, new Date())
    scoped(received.queries[0])
    const start = fake([{ ready: true, row: ROW }])
    await startTransferDeposit(start, 2, 900, new Date("2026-12-13T13:30:00Z"))
    expect(start.queries).toHaveLength(2)
    start.queries.forEach(scoped)
    expect(start.queries[1].params).toContain("2026-12-14T13:30:00.000Z")
  })

  it("sans migration : aucune écriture, aucune instruction", async () => {
    const db = fake([{ ready: false, row: { depositType: "percent" } }])
    await startTransferDeposit(db, 2, 900, new Date())
    expect(db.queries).toHaveLength(1)
    const settings = await readDepositSettings(fake([{ ready: false, row: null }]), 2)
    expect(settings).toMatchObject({ ready: false, mode: null, iban: "" })
  })

  it("instructions : réservation en attente seulement, IBAN du tenant", async () => {
    const input = { companyId: 2, bookingId: 900, reference: "DF-20261220-4821", timeZone: "Europe/Paris" }
    const waiting = fake([{ status: "pending", dueAt: "2026-12-15T13:30:00", receivedAt: null }], [{ ready: true, row: ROW }])
    expect(await loadTransferInstructions(waiting, input)).toEqual({
      holder: "Atelier B",
      iban: "FR76 3000 6000 0112 3456 7890 189",
      wero: null,
      reference: "DF-20261220-4821",
      dueLabel: "mardi 15 décembre à 14 h 30",
    })
    waiting.queries.forEach(scoped)
    const other = fake([{ status: null, dueAt: null, receivedAt: null }])
    expect(await loadTransferInstructions(other, input)).toBeNull()
    expect(other.queries).toHaveLength(1)
  })
})

describe("L185 — e-mail client", () => {
  const data: BookingEmailData = {
    reference: "DF-20261220-4821",
    customerName: "Léa Moreau",
    date: "2026-12-20",
    startTime: "10:00",
    endTime: "12:00",
    totalDurationMin: 120,
    address: "1 rue des Lilas",
    items: [{ serviceName: "Lavage", vehicleTypeName: "Citadine", priceCents: 15000 }],
    servicesCents: 15000,
    optionsCents: 0,
    travelFeeCents: 0,
    totalCents: 15000,
    depositCents: 4500,
    depositInstructions: "Ancienne consigne",
    businessName: "Atelier Martin",
  }

  it("IBAN, titulaire, Wero, référence et date limite", () => {
    const { html } = clientConfirmationEmail({
      ...data,
      deposit: {
        holder: "Atelier <Martin>",
        iban: formatIban(IBAN),
        wero: "06 12 34 56 78",
        reference: data.reference,
        dueLabel: "mardi 15 décembre à 14 h 30",
      },
    })
    for (const text of ["FR76 3000 6000 0112 3456 7890 189", "06 12 34 56 78", "DF-20261220-4821", "mardi 15 décembre à 14 h 30"])
      expect(html).toContain(text)
    expect(html).toContain("Atelier &lt;Martin&gt;")
    expect(html).not.toContain("Ancienne consigne")
  })
  it("sans IBAN enregistré : les anciennes instructions", () => {
    expect(clientConfirmationEmail(data).html).toContain("Ancienne consigne")
  })
})

describe("L185 — exposition de l'IBAN", () => {
  it("page de confirmation : coordonnées et lien « Gérer » seulement avec le jeton", () => {
    const page = read("app/(site)/reservation/confirmation/page.tsx")
    expect(page).toContain("token === booking.manageToken")
    expect(page).toContain("hasToken && transfer")
    expect(page).toContain("hasToken && booking.status")
  })
  it("récapitulatif : coordonnées seulement avec le jeton", () => {
    expect(read("app/(site)/reservation/actions.ts")).toContain("token === booking.manageToken")
  })
  it("aucun journal ne reçoit l'IBAN", () => {
    for (const file of ["lib/booking/deposit.ts", "components/booking/deposit-instructions.tsx"])
      expect(read(file)).not.toContain("console.")
  })
})

describe("L185 — migration additive et idempotente", () => {
  const sql = read("scripts/deposit-mode-migration.sql").replace(/--.*$/gm, "")
  it("que des ADD COLUMN IF NOT EXISTS", () => {
    const statements = sql.split(";").map((s) => s.trim()).filter(Boolean)
    expect(statements).toHaveLength(8)
    for (const s of statements) expect(s).toMatch(/^ALTER TABLE "(settings|bookings)" ADD COLUMN IF NOT EXISTS/)
    expect(sql).not.toMatch(/\b(DROP|RENAME|TYPE)\b/i)
  })
})
