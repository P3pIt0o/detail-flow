import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { homeAddress, todayIn } from "@/lib/admin/last-service"

const read = (p: string) => readFileSync(p, "utf8")

describe("adresse de l'atelier", () => {
  const atelier = "1 rue de l'Atelier, 01630 Challex"
  it("n'est jamais présentée comme l'adresse du client", () => {
    expect(homeAddress(atelier, atelier)).toBeNull()
    expect(homeAddress("12 rue des Lilas", atelier)).toBe("12 rue des Lilas")
    expect(homeAddress("12 rue des Lilas", null)).toBe("12 rue des Lilas")
    expect(homeAddress(null, atelier)).toBeNull()
  })
  it("fiche client sans fiche enregistrée : adresse filtrée", () => {
    expect(read("lib/admin/client-profile.ts")).toContain("homeAddress(booking.address")
  })
})

describe("« aujourd'hui » dans le fuseau de l'entreprise", () => {
  const now = new Date("2026-12-14T02:00:00Z")
  it("suit le fuseau, et retombe sur Paris s'il est invalide", () => {
    expect(todayIn("America/Guadeloupe", now)).toBe("2026-12-13")
    expect(todayIn("Europe/Paris", now)).toBe("2026-12-14")
    expect(todayIn("n'importe quoi", now)).toBe("2026-12-14")
  })
  it("écran et actions lisent le fuseau de l'entreprise", () => {
    for (const f of ["page.tsx", "actions.ts"]) {
      expect(read(`app/admin/(dashboard)/reservations/nouveau/${f}`)).toContain("getCompanyTimezone(")
    }
  })
})

describe("réservations illisibles", () => {
  it("l'écran le dit au lieu de vider la liste en silence", () => {
    expect(read("app/admin/(dashboard)/reservations/nouveau/page.tsx")).toContain("historyFailed={historyFailed}")
    expect(read("components/admin/new-booking-form.tsx")).toContain("{historyFailed && ")
  })
})
