import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { depositModeNotice, legacyDepositInfo } from "@/lib/booking/deposit"
import { clientConfirmationEmail, type BookingEmailData } from "@/lib/email/templates"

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

describe("L185 — acompte sans aucun moyen de le payer", () => {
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
    businessName: "Atelier Martin",
  }
  const CONTACT = "le professionnel vous contactera pour le règlement"

  it("e-mail : annonce que le professionnel contactera le client", () => {
    expect(clientConfirmationEmail(data).html).toContain(CONTACT)
  })

  it("e-mail : rien d'ajouté quand un moyen de payer est indiqué", () => {
    expect(clientConfirmationEmail({ ...data, depositInstructions: "Chèque à l’atelier" }).html).not.toContain(CONTACT)
    expect(clientConfirmationEmail({ ...data, depositCents: 0 }).html).not.toContain(CONTACT)
  })

  it("pages de confirmation : même annonce", () => {
    expect(read("app/(site)/reservation/confirmation/page.tsx")).toContain(CONTACT)
    const success = read("components/booking-v2/success-screen.tsx")
    expect(success).toContain(CONTACT)
    expect(success).not.toContain("Les instructions sont dans")
  })

  it("onglet Paiements : le professionnel est averti quand « Par carte » n'encaisse rien", () => {
    expect(depositModeNotice("card", false)).toContain("aucun moyen de le régler")
    expect(depositModeNotice("card", true)).toBeNull()
    expect(read("app/admin/(dashboard)/parametres/page.tsx")).toMatch(/depositModeNotice\(\s*depositSettings\?\.mode \?\? null,/)
  })
})

describe("L185 — présentation demandée par la fiche", () => {
  it("aucun libellé d'acompte en 12 px", () => {
    expect(read("components/admin/settings/deposit-settings.tsx")).not.toContain("text-xs")
    expect(read("components/admin/reservations-table.tsx")).not.toMatch(/text-xs[^\n]*\n?[^\n]*Acompte en retard/)
  })

  it("« Acompte en retard » : contraste d'au moins 4,5:1 sur fond clair", () => {
    expect(read("components/admin/reservations-table.tsx")).toMatch(/text-amber-800[^"]*">\s*Acompte en retard/)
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
