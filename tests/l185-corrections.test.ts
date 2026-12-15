import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { bookingPaymentMode, depositDueAt, resolveDepositChoice, startTransferDeposit } from "@/lib/booking/deposit"
import { DepositSettings } from "@/components/admin/settings/deposit-settings"

vi.mock("@/app/admin/(dashboard)/parametres/actions", () => ({ saveDepositChoice: vi.fn() }))

const NOW = new Date("2026-12-13T13:30:00Z")

describe("L185 — la date limite ne dépasse jamais le rendez-vous", () => {
  it("rendez-vous avant la fin du délai : la limite est le début du rendez-vous", () => {
    const appointment = new Date("2026-12-14T08:00:00Z")
    expect(depositDueAt(NOW, 48, appointment)).toEqual(appointment)
  })

  it("rendez-vous plus lointain ou inconnu : le délai choisi s'applique", () => {
    expect(depositDueAt(NOW, 24, new Date("2026-12-20T08:00:00Z")).toISOString()).toBe("2026-12-14T13:30:00.000Z")
    expect(depositDueAt(NOW, 24, null).toISOString()).toBe("2026-12-14T13:30:00.000Z")
  })

  it("la date bornée est celle enregistrée sur la réservation", async () => {
    const params: unknown[][] = []
    const results = [[{ ready: true, row: { depositMode: "transfer", depositIban: "FR76", depositDelayHours: 72 } }], []]
    const db = {
      execute: async (query: SQL) => {
        params.push(new PgDialect().sqlToQuery(query).params)
        return { rows: results[params.length - 1] }
      },
    }
    await startTransferDeposit(db, 2, 900, NOW, new Date("2026-12-14T08:00:00Z"))
    expect(params[1]).toContain("2026-12-14T08:00:00.000Z")
  })
})

describe("L185 — le choix enregistré prime", () => {
  const collecting = { depositType: "percent", depositValue: 30, methods: "stripe", connected: true, collectingDepositOnline: true }

  it("« virement » ou « aucun » reste affiché même si le paiement en ligne est actif", () => {
    expect(resolveDepositChoice({ ...collecting, stored: "transfer" })).toBe("transfer")
    expect(resolveDepositChoice({ ...collecting, stored: "none" })).toBe("none")
    expect(resolveDepositChoice({ ...collecting, stored: null })).toBe("card")
  })

  it("le choix lu à la réservation est celui de l'entreprise de la réservation", async () => {
    const seen: unknown[][] = []
    const db = {
      execute: async (query: SQL) => {
        seen.push(new PgDialect().sqlToQuery(query).params)
        return { rows: [{ ready: true, row: { depositMode: "transfer" } }] }
      },
    }
    expect(await bookingPaymentMode(db, 2, "deposit")).toBe("none")
    expect(seen).toEqual([[2]])
  })

  it("sans paiement en ligne, aucune lecture ; lecture en échec : échec fermé (aucune carte)", async () => {
    const execute = vi.fn(async () => {
      throw new Error("base indisponible")
    })
    expect(await bookingPaymentMode({ execute }, 2, "none")).toBe("none")
    expect(execute).not.toHaveBeenCalled()
    expect(await bookingPaymentMode({ execute }, 2, "full")).toBe("none")
  })
})

describe("L185 — réglage « Par carte »", () => {
  const props = {
    initialChoice: "card" as const,
    depositType: "percent",
    depositValue: 30,
    iban: "",
    holder: "",
    wero: "",
    delayHours: 48,
    connected: true,
    collecting: true,
    cardAllowed: true,
    paymentsHref: "/admin/parametres?tab=payments",
  }
  const render = (patch: Partial<typeof props> = {}) =>
    renderToStaticMarkup(createElement(DepositSettings, { ...props, ...patch }))
  const INACTIVE = "Le paiement en ligne n’est pas actif"

  it("paiement en ligne coupé : l'écran le dit et invite à enregistrer", () => {
    expect(render({ collecting: false })).toContain(INACTIVE)
    expect(render()).not.toContain(INACTIVE)
  })

  it("compte non relié : le bouton est dans la carte « Par carte », avant les autres choix", () => {
    const html = render({ connected: false, collecting: false })
    const link = html.indexOf("Relier mon compte de paiement")
    expect(link).toBeGreaterThan(-1)
    expect(link).toBeLessThan(html.indexOf("Par virement ou Wero"))
    expect(html).not.toContain(INACTIVE)
  })

  it("virement sans IBAN : les anciennes instructions encore envoyées restent visibles", () => {
    const old = { initialChoice: "transfer" as const, currentInstructions: "Chèque à l’atelier" }
    const shown = (patch: object) =>
      renderToStaticMarkup(createElement(DepositSettings, { ...props, ...old, ...patch }))
    expect(shown({})).toContain("Chèque à l’atelier")
    // IBAN enregistré : le texte écrit automatiquement les remplace.
    expect(shown({ iban: "FR7630006000011234567890189" })).not.toContain("Chèque à l’atelier")
    expect(shown({ currentInstructions: "  " })).not.toContain("Vos instructions actuelles")
  })
})
