import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const src = (p: string) => readFileSync(p, "utf8")

describe("L94 — tests de source (garde-fous)", () => {
  it("migration additive et idempotente, sans DROP/RENAME/ALTER TYPE", () => {
    const sql = src("scripts/team-staff-migration.sql")
    expect(sql.startsWith("-- L94")).toBe(true)
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER\s+COLUMN|\bTYPE\b/i)
    const creates = sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^\n]*/g) ?? []
    expect(creates.length).toBeGreaterThanOrEqual(10)
    for (const c of creates) expect(c).toContain("IF NOT EXISTS")
    for (const t of ["team_staff", "team_staff_hours", "team_staff_time_off", "team_staff_services", "booking_staff"]) expect(sql).toContain(t)
  })

  it("mode équipe : le droit team_members est vérifié côté serveur, après un unique SELECT", () => {
    const s = src("lib/team/staff.ts")
    expect(s).toContain('canUseFeature(companyId, "team_members")')
    expect(s.indexOf("limit(1)")).toBeLessThan(s.indexOf("canUseFeature(companyId"))
    expect(s).toMatch(/isMissingTableError\(e\)\) return null/)
  })

  it("chemin historique : getAvailability sans équipe garde computeSlotStarts, la réservation garde son contrôle de chevauchement", () => {
    expect(src("lib/booking/availability.ts")).toContain("if (!team) return computeSlotStarts({ ...input, minStartFromNotice: minStart })")
    const a = src("app/(site)/reservation/actions.ts")
    expect(a).toContain("const active = await getActiveBookingsForDate(date, companyId)")
    expect(a).toMatch(/if \(team\) \{\s*staffId = await pickStaff/)
  })

  it("concurrence : le verrou entreprise+date est pris AVANT le choix du collaborateur (réservation et déplacement)", () => {
    for (const f of ["app/(site)/reservation/actions.ts", "lib/booking/reschedule.ts"]) {
      const s = src(f)
      expect(s.indexOf("pg_advisory_xact_lock(${companyId}")).toBeGreaterThan(-1)
      expect(s.indexOf("pg_advisory_xact_lock(${companyId}")).toBeLessThan(s.indexOf("pickStaff(tx"))
    }
    const c = src("lib/team/staff-assignment.ts")
    expect(c.indexOf("pg_advisory_xact_lock")).toBeLessThan(c.indexOf("managerCandidates(tx"))
    expect(src("scripts/team-staff-migration.sql")).toContain('booking_staff_slot_unique ON booking_staff ("staffId", date, "startTime")')
  })

  it("annulation : libère le collaborateur ; déplacement : réattribue sous verrou", () => {
    expect(src("lib/booking/cancel.ts")).toContain("releaseStaff(companyId, existing.id)")
    expect(src("lib/booking/reschedule.ts")).toContain("preferStaffId: cur?.staffId")
  })

  it("tenants : toute lecture/écriture des tables d'équipe est filtrée par companyId", () => {
    const a = src("lib/team/staff-actions.ts")
    expect(a).toMatch(/ownsStaff[\s\S]*teamStaff\.companyId, companyId/)
    for (const t of ["teamStaffHours", "teamStaffServices", "teamStaffTimeOff"]) expect(a).toContain(`eq(${t}.companyId, companyId)`)
    expect(a).toContain("eq(companyMembers.companyId, companyId)") // le compte lié appartient au tenant
    expect(a).toContain("mine.has(id)") // prestations du tenant seulement
    const asg = src("lib/team/staff-assignment.ts")
    expect(asg).toContain("eq(bookings.companyId, companyId)")
    expect(asg).toContain("eq(bookingStaff.companyId, companyId)")
    const st = src("lib/team/staff.ts")
    for (const t of ["teamStaffHours", "teamStaffTimeOff", "teamStaffServices"]) expect(st).toContain(`eq(${t}.companyId, companyId)`)
  })

  it("actions : gérant + droit revérifiés, companyId jamais lu du formulaire", () => {
    const s = src("app/admin/(dashboard)/equipe/actions.ts")
    expect(s).toMatch(/async function staffGuard[\s\S]*canManageTeam[\s\S]*team_members|async function staffGuard\(\) \{\s*const ctx = await guard\(\)[\s\S]*team_members/)
    expect(s).not.toMatch(/get\("companyId"\)/)
    expect(s).toContain("changeBookingStaff(ctx.tenant.id")
    expect(src("lib/team/staff-assignment.ts")).toContain("Collaborateur introuvable ou inactif.")
  })

  it("agenda : le Collaborateur est forcé sur son profil, ?collab= ignoré ; sans profil = aucun rendez-vous", () => {
    const p = src("app/admin/(dashboard)/calendrier/page.tsx")
    const mgr = p.indexOf("if (isManager && team)")
    const emp = p.indexOf('mine === "none"')
    expect(mgr).toBeGreaterThan(-1)
    expect(emp).toBeGreaterThan(mgr)
    // `collab` n'est lu que dans la branche gérant.
    expect(p.indexOf("sp.collab")).toBeGreaterThan(mgr)
    expect(p.indexOf("sp.collab")).toBeLessThan(emp)
    expect(p).toContain('"none"')
    expect(src("lib/admin/queries.ts")).toContain('if (staff === "none") return []')
  })

  it("tunnel v2 : les prestations du panier filtrent les créneaux affichés (compétence)", () => {
    const tunnel = src("components/booking-v2/booking-v2.tsx")
    expect(tunnel.match(/serviceIds(=\{|: )selectionsPayload\(\)\.map\(\(s\) => s\.serviceId\)/g)).toHaveLength(2)
    const step = src("components/booking-v2/step-datetime.tsx")
    expect(step).toContain("getAvailabilityRangeAction(dates, durationMin, vehicleCount, serviceIds)")
    expect(step).toContain("getAdvisedSlotsAction(travel?.address ?? address, activeDate as string, durationMin, vehicleCount, serviceIds)")
    // La clé SWR change avec le panier : pas de créneaux resservis d'une autre prestation.
    expect(step.match(/reloadKey, serviceKey\]/g)).toHaveLength(3)
    expect(step).toContain("findFirstAvailableDateAction(durationMin, vehicleCount, serviceIds)")
    expect(src("components/booking/step-datetime.tsx")).toContain("findFirstAvailableDateAction(durationMin, vehicleCount, serviceIds)")
  })

  it("fiche d'un rendez-vous : un Collaborateur ne peut ouvrir que les siens", () => {
    const p = src("app/admin/(dashboard)/reservations/[id]/page.tsx")
    expect(p).toContain("if (!(await canSeeBooking(currentTenant.id, { role, isSuperAdmin, user }, booking.id))) notFound()")
  })

  it("gérant : conversion et saisie manuelle placent comme lui, l'alerte de chevauchement suit les agendas", () => {
    for (const f of ["app/admin/(dashboard)/demandes/actions.ts", "app/admin/(dashboard)/reservations/nouveau/actions.ts"]) {
      expect(src(f)).toContain("pickStaffForManager(")
      expect(src(f)).not.toMatch(/\bpickStaff\(/)
    }
    expect(src("lib/booking/admin-booking.ts")).toContain("deps.schedule(companyId, input.date, {")
  })

  it("Collaborateur : liens de facture et « Relier à mon téléphone » masqués", () => {
    expect(src("app/admin/(dashboard)/calendrier/page.tsx")).toContain("phoneSync={isManager}")
    expect(src("components/admin/visit/visit-flow.tsx").match(/p\.canOpenInvoice !== false/g)).toHaveLength(2)
    expect(src("app/admin/(dashboard)/reservations/[id]/fin-de-visite/page.tsx")).toContain("canOpenInvoice={")
    expect(src("app/admin/(dashboard)/clients/[id]/page.tsx")).toContain("visibleBookingIds(tenant.id, member)")
  })
})
