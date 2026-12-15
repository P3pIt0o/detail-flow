import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { depositModeNotice } from "@/lib/booking/deposit"
import { DepositSettings } from "@/components/admin/settings/deposit-settings"

vi.mock("@/app/admin/(dashboard)/parametres/actions", () => ({ saveDepositChoice: vi.fn() }))

const props = {
  initialChoice: "card" as "card" | "transfer" | "none",
  depositType: "percent",
  depositValue: 30,
  iban: "",
  holder: "",
  wero: "",
  delayHours: 48,
  connected: true,
  collecting: false,
  fullPayment: true,
  offersFull: false,
  cardAllowed: true,
  paymentsHref: "/admin/parametres?tab=payments",
}
const render = (patch: Partial<typeof props> = {}) =>
  renderToStaticMarkup(createElement(DepositSettings, { ...props, ...patch }))

describe("L185 — paiement intégral : l'effet est annoncé avant l'enregistrement", () => {
  it.each([
    ["card", "ils ne paieront plus que l’acompte"],
    ["transfer", "le paiement en ligne à la réservation s’arrête"],
  ] as const)("choix %s : effet annoncé et case à cocher", (initialChoice, effect) => {
    const html = render({ initialChoice })
    expect(html).toContain("Vos clients paient aujourd’hui la totalité en ligne")
    expect(html).toContain(effect)
    expect(html).toContain('name="confirmLeaveFull"')
    expect(html).not.toContain("rien n’est encaissé")
  })

  it("« pas d'acompte » : la totalité reste demandée, rien à confirmer", () => {
    const html = render({ initialChoice: "none" })
    expect(html).toContain("continuent de payer la totalité en ligne")
    expect(html).not.toContain('name="confirmLeaveFull"')
  })

  it.each([
    ["transfer", "ils paieront l’acompte par virement ou Wero"],
    ["none", "ils ne pourront plus payer la totalité en ligne"],
  ] as const)("« au choix » actif, choix %s : effet annoncé et case à cocher", (initialChoice, effect) => {
    const html = render({ initialChoice, fullPayment: false, offersFull: true })
    expect(html).toContain("peuvent aujourd’hui payer la totalité en ligne")
    expect(html).toContain(effect)
    expect(html).toContain('name="confirmLeaveFull"')
  })

  it("« au choix » gardé par « Par carte » : aucun message", () => {
    expect(render({ fullPayment: false, offersFull: true })).not.toContain('name="confirmLeaveFull"')
  })

  it("sans paiement intégral, aucun de ces messages", () => {
    expect(render({ fullPayment: false, collecting: true })).not.toContain("la totalité en ligne")
  })
})

describe("L185 — onglet Paiements : le choix d'acompte qui écarte l'encaissement est signalé", () => {
  it("virement et « pas d'acompte » : message ; carte ou rien d'enregistré : aucun", () => {
    expect(depositModeNotice("transfer")).toContain("rien n’est encaissé en ligne")
    expect(depositModeNotice("none")).toContain("Seul le paiement intégral")
    expect(depositModeNotice("card")).toBeNull()
    expect(depositModeNotice(null)).toBeNull()
  })
})
