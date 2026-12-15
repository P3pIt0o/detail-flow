import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const src = (p: string) => readFileSync(p, "utf8")

describe("L93 — agenda du Collaborateur", () => {
  it("la page calendrier passe canManage (faux pour le Collaborateur) jusqu'au dialogue", () => {
    expect(src("app/admin/(dashboard)/calendrier/page.tsx")).toContain("canManage={phoneSync}")
    expect(src("components/admin/admin-calendar.tsx")).toContain("canManage={canManage}")
  })
  it("le dialogue ne propose que « terminée » et masque la facture sans canManage", () => {
    const d = src("components/admin/booking-detail-dialog.tsx")
    expect(d).toContain("onlyCompleted={!canManage}")
    expect(d).toContain('canManage && booking.status === "completed"')
    expect(src("components/admin/booking-status-actions.tsx")).toContain('t.to === "completed"')
  })
  it("le layout masque « Copier mon lien / Voir mon site » au Collaborateur", () => {
    expect(src("app/admin/(dashboard)/layout.tsx")).toContain("hideShareActions={hideShareActions || isEmployee}")
  })
})
