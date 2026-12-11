import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams() }))

import { StepContact } from "@/components/booking-v2/step-contact"
import { CLZ_BOOKING_HREF } from "@/components/custom-sites/cleanyzer/tokens"
import { legacyReservationRedirect } from "@/lib/booking-link/tunnel"
import { hasCgv, CGV_MISSING_WARNING } from "@/lib/booking-link/settings"

const ACCEPT = "vous acceptez les conditions générales de vente"
const props = {
  contact: { firstName: "", lastName: "", email: "", phone: "" },
  onContact: () => {},
  serviceId: 1,
  vehicles: [],
  services: [],
  vehicleTypes: [],
  options: [],
  priceMap: {},
  date: null,
  startTime: null,
  address: "",
  travelFeeCents: 0,
  durationMin: 60,
  subtotalCents: 5000,
  totalCents: 5000,
  paymentPlan: "online_full" as const,
  depositType: "none",
  depositValue: 0,
  promo: { input: "", onInput: () => {}, applied: null, error: null, loading: false, onApply: () => {}, onClear: () => {} },
  remember: false,
  onRemember: () => {},
  error: null,
  part: "recap" as const,
}
const render = (extra: object) => renderToStaticMarkup(createElement(StepContact, { ...props, ...extra } as never))

describe("L108 CGV absentes (décision du 01/12)", () => {
  it("sans CGV : pas de phrase d'acceptation, la phrase sur le montant reste", () => {
    const html = render({ cgvAvailable: false })
    expect(html).not.toContain(ACCEPT)
    expect(html).toContain("Le montant final est")
  })

  it("avec CGV (et par défaut, site standard) : phrase d'acceptation présente", () => {
    expect(render({ cgvAvailable: true })).toContain(ACCEPT)
    expect(render({})).toContain(ACCEPT)
  })

  it("hasCgv : vide ou espaces = absentes", () => {
    expect(hasCgv(null)).toBe(false)
    expect(hasCgv("   ")).toBe(false)
    expect(hasCgv("Article 1")).toBe(true)
  })

  it("« Mon lien » : l'avertissement n'est câblé que si les CGV sont vides", () => {
    expect(CGV_MISSING_WARNING).toBe(
      "Vos conditions générales de vente ne sont pas renseignées : ajoutez-les pour que vos clients puissent les consulter avant de réserver.",
    )
    const page = readFileSync("app/admin/(dashboard)/mon-lien/page.tsx", "utf8")
    expect(page).toContain("cgvMissing={!hasCgv(tenant.cgv)}")
    const editor = readFileSync("components/admin/booking-link/booking-link-editor.tsx", "utf8")
    expect(editor).toMatch(/cgvMissing && /)
    expect(editor).toContain("CGV_MISSING_WARNING")
  })

  it("le tunnel passe cgvAvailable selon les CGV du tenant", () => {
    const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
    expect(page).toContain("hasCgv: hasCgv(tenant.cgv)")
    const bv2 = readFileSync("components/booking-v2/booking-v2.tsx", "utf8")
    expect(bv2).toContain("cgvAvailable={tunnel.hasCgv}")
  })

  it("Cleanyzer garde <domaine>/reservation (jamais redirigé vers /r)", () => {
    expect(CLZ_BOOKING_HREF).toMatch(/\/reservation$/)
    expect(
      legacyReservationRedirect({ slug: "clz", onboardingIntent: "booking_only", customSiteKey: "cleanyzer", searchParams: {} }),
    ).toBeNull()
  })
})

describe("L108 rétractation : renvoi à service-public.fr, sans promesse", () => {
  const src = readFileSync("components/booking-link/booking-link-legal.tsx", "utf8")
  it("cité avec et sans CGV, en texte seul (pas de lien sortant)", () => {
    expect(src.match(/service-public\.fr/g)).toHaveLength(2)
    expect(src).not.toMatch(/https?:\/\/(www\.)?service-public/)
    expect(src).not.toMatch(/14 jours|quatorze/i)
  })
})
