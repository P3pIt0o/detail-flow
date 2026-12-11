import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"

/** L132 — écran Aujourd'hui : prénom, période du mois précédent, lien « Réglages Flow », lien brut retiré. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))

import { TodayScreen } from "@/components/admin/today/today-screen"
import { ShareLink } from "@/components/admin/today/share-link"
import { firstNameOf } from "@/lib/admin/person-name"
import { samePeriod, type TodayModel } from "@/lib/admin/today"
import { getFlowPack } from "@/lib/flow/pack"

const model = {
  setup: null,
  day: null,
  week: null,
  main: null,
  todo: [],
  figures: null,
  traffic: null,
  shareUrl: "https://x.test/reservation?tenant=durant",
  toFinish: null,
  dayTotalCents: null,
  vehicleCount: 0,
  dateLabel: "Lundi 30 novembre",
} as unknown as TodayModel

const LINK = getFlowPack().calls.invite.settingsLink
const flow = { invite: false, callTime: "19:00", voice: false, href: "/admin/flow" }
const screen = (flowPlan: React.ReactNode) =>
  renderToStaticMarkup(
    createElement(TodayScreen, { model, firstName: "Clément", tenant: null, statsHref: "/admin/analyse", flow, flowPlan }),
  )

describe("L132 — prénom", () => {
  it("premier mot, jamais le nom de famille ; vide ou e-mail → aucun", () => {
    expect(firstNameOf("Clément Durant")).toBe("Clément")
    expect(firstNameOf("DUPONT Jean")).toBe("Jean")
    expect(firstNameOf("Clément")).toBe("Clément")
    expect(firstNameOf("")).toBeNull()
    expect(firstNameOf("  ")).toBeNull()
    expect(firstNameOf("clement@x.fr")).toBeNull()
    expect(firstNameOf(null)).toBeNull()
  })
})

describe("L132 — même date le mois dernier (bornes inchangées)", () => {
  it("31 mars → fin février (bissextile ou non), 30 et 31, 1er du mois", () => {
    expect(samePeriod("2027-03-31")).toMatchObject({ prevStart: "2027-02-01", prevEnd: "2027-02-28" })
    expect(samePeriod("2028-03-31")).toMatchObject({ prevStart: "2028-02-01", prevEnd: "2028-02-29" })
    expect(samePeriod("2026-12-31")).toMatchObject({ prevEnd: "2026-11-30" })
    expect(samePeriod("2026-12-30")).toMatchObject({ prevEnd: "2026-11-30" })
    expect(samePeriod("2026-10-30")).toMatchObject({ prevEnd: "2026-09-30" })
    expect(samePeriod("2026-12-01")).toMatchObject({ monthStart: "2026-12-01", prevStart: "2026-11-01", prevEnd: "2026-11-01" })
    expect(samePeriod("2027-01-15")).toMatchObject({ prevStart: "2026-12-01", prevEnd: "2026-12-15" })
  })
})

describe("L132 — lien « Réglages Flow »", () => {
  it("absent sans bloc Flow affiché", () => {
    expect(screen(null)).not.toContain(LINK)
  })

  it("présent juste sous le bloc plan Flow", () => {
    const out = screen(createElement("p", null, "BLOC-PLAN"))
    expect(out).toContain(LINK)
    expect(out.indexOf(LINK)).toBeGreaterThan(out.indexOf("BLOC-PLAN"))
  })

  it("écran Aujourd'hui : le bloc L130 n'est rendu que s'il a un contenu", () => {
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/page.tsx"), "utf8")
    expect(page).toContain("briefHasContent(flowBrief)")
  })
})

describe("L132 — partage du lien de réservation", () => {
  it("le lien brut n'est plus affiché ; copier, QR code et WhatsApp restent", () => {
    const out = renderToStaticMarkup(createElement(ShareLink, { url: "https://www.example.test/reservation?tenant=durant" }))
    expect(out).not.toContain("www.example.test/reservation?tenant=durant</p>")
    expect(out).not.toMatch(/>[^<]*example\.test[^<]*</)
    expect(out).toContain("Copier mon lien")
    expect(out).toContain("QR code")
    expect(out).toContain("WhatsApp")
  })
})
