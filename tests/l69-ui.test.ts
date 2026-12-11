import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (p: string) => readFileSync(p, "utf8")

describe("L69 — boutons « Ajouter à mon agenda » (C5)", () => {
  it("confirmation : lien simple pleine largeur mobile, masqué si annulée", () => {
    const s = read("app/(site)/reservation/confirmation/page.tsx")
    expect(s).toContain("Ajouter à mon agenda")
    expect(s).toContain("/reservation/agenda?ref=")
    expect(s).toContain("w-full")
    expect(s).toContain("sm:w-auto")
    expect(s).toContain('booking.status !== "cancelled"')
  })
  it("gérer : seulement dans la branche non annulée", () => {
    const s = read("app/(site)/reservation/gerer/[token]/page.tsx")
    expect(s).toContain("/reservation/agenda?token=")
    expect(s.indexOf("/reservation/agenda?token=")).toBeGreaterThan(s.indexOf("isCancelled ? ("))
    expect(s).toContain("sm:w-auto")
  })
})
