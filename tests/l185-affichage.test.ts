import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { legacyDepositInfo } from "@/lib/booking/deposit"

const read = (path: string) => readFileSync(path, "utf8")
const OLD = { methods: "transfer,stripe", instructions: "Virement sur FR00 ancien" }

function fake(mode: string | null) {
  const seen: unknown[][] = []
  return {
    seen,
    execute: async (query: SQL) => {
      seen.push(new PgDialect().sqlToQuery(query).params)
      return { rows: [{ ready: true, row: { depositMode: mode } }] }
    },
  }
}

describe("L185 — « Par carte » enregistré : plus d'anciennes consignes au client", () => {
  it("ni anciennes cases ni texte libre, lecture bornée à l'entreprise", async () => {
    const db = fake("card")
    expect(await legacyDepositInfo(db, 2, OLD)).toEqual({ methods: null, instructions: null })
    expect(db.seen).toEqual([[2]])
  })

  it("virement, ou aucun choix enregistré : les anciennes consignes restent", async () => {
    expect(await legacyDepositInfo(fake("transfer"), 2, OLD)).toEqual(OLD)
    expect(await legacyDepositInfo(fake(null), 2, OLD)).toEqual(OLD)
  })

  it("e-mail et page de confirmation passent par cette règle", () => {
    expect(read("lib/email/notifications.ts")).toContain("legacyDepositInfo(db, booking.companyId")
    expect(read("app/(site)/reservation/confirmation/page.tsx")).toContain("legacyDepositInfo(db, booking.companyId")
  })
})

describe("L185 — présentation demandée par la fiche", () => {
  it("aucun libellé d'acompte en 12 px", () => {
    expect(read("components/admin/settings/deposit-settings.tsx")).not.toContain("text-xs")
    expect(read("components/admin/reservations-table.tsx")).not.toMatch(/text-xs[^\n]*\n?[^\n]*Acompte en retard/)
  })

  it("« Paiements et factures » : onglets en grille égale, libellé « Promos »", () => {
    const page = read("app/admin/(dashboard)/parametres/page.tsx")
    expect(page).toContain("grid w-full grid-flow-col auto-cols-fr")
    expect(page).toContain('t.value === "promo" ? "Promos" : t.label')
  })

  it("« Acompte reçu le » est dans un encadré", () => {
    expect(read("app/admin/(dashboard)/reservations/[id]/page.tsx")).toMatch(
      /deposit\?\.receivedAt && \(\s*<section className="rounded-xl border/,
    )
  })
})
