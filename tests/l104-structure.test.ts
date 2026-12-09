import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const FILES = [
  "lib/booking/admin-booking.ts",
  "lib/admin/day-agenda.ts",
  "lib/admin/last-service.ts",
  "app/admin/(dashboard)/reservations/nouveau/page.tsx",
  "app/admin/(dashboard)/reservations/nouveau/actions.ts",
  "components/admin/new-booking-form.tsx",
  "components/admin/booking-contact-actions.tsx",
]
const read = (p: string) => readFileSync(p, "utf8")

describe("L104 — structure", () => {
  it("aucun vocabulaire animalier (animal, toilettage, pelage, chien)", () => {
    for (const f of FILES) expect(read(f), f).not.toMatch(/animal|animaux|toilettage|pelage|chien|\bchat\b/i)
  })
  it("l'action serveur prend companyId de requireCompanyMember, jamais de la saisie", () => {
    const a = read("app/admin/(dashboard)/reservations/nouveau/actions.ts")
    expect(a).toContain("requireCompanyMember")
    expect(a).not.toMatch(/input\.companyId|formData|requireCompanyId\(|resolvePublicRequestTenant/)
    expect(a).not.toMatch(/from "[^"]*(stripe|payments)[^"]*"/i)
  })
  it("toute lecture tenant de l'écran est filtrée par companyId", () => {
    const p = read("app/admin/(dashboard)/reservations/nouveau/page.tsx")
    expect(p).toContain("eq(clients.companyId, companyId)")
    expect(p).toContain("eq(bookings.companyId, companyId)")
    const a = read("app/admin/(dashboard)/reservations/nouveau/actions.ts")
    expect(a).toContain("eq(bookings.companyId, tenant.id)")
  })
  it("pas de prix, d'acompte ni de promo venant du navigateur", () => {
    const m = read("lib/booking/admin-booking.ts")
    expect(m).toContain("depositCents: 0")
    expect(m).not.toMatch(/promoCode|priceCents:\s*l\./)
  })
  it("le formulaire n'envoie aucun companyId", () => {
    expect(read("components/admin/new-booking-form.tsx")).not.toMatch(/companyId/)
  })
  it("annulation : confirmation avant l'action, texte « E-mail » avec trait d'union", () => {
    expect(read("components/admin/booking-status-actions.tsx")).toContain("Annuler ce rendez-vous ?")
    expect(read("components/admin/booking-contact-actions.tsx")).toContain("Envoyer un e-mail")
  })
})
