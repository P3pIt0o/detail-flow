import "server-only"
import { db } from "@/lib/db"
import { companies, companyMembers, bookings, user as userTable, session, services, businessHours } from "@/lib/db/schema"
import { asc, eq, max, min } from "drizzle-orm"
import type { TenantFacts } from "./acquisition"

/**
 * L65 — LECTURE SEULE, volontairement GLOBALE (tous tenants) : réservée au
 * super-admin (page protégée par requireSuperAdmin, export par jeton serveur).
 * 6 requêtes agrégées, aucune boucle par tenant. Aucune donnée client final.
 */
export async function loadTenantFacts(): Promise<TenantFacts[]> {
  const [comps, svc, hours, bk, act, owners] = await Promise.all([
    db
      .select({ id: companies.id, name: companies.name, createdAt: companies.createdAt, licensePlan: companies.licensePlan, status: companies.status })
      .from(companies),
    db.selectDistinct({ companyId: services.companyId }).from(services).where(eq(services.visible, true)),
    db.selectDistinct({ companyId: businessHours.companyId }).from(businessHours).where(eq(businessHours.isOpen, true)),
    db
      .select({ companyId: bookings.companyId, first: min(bookings.createdAt), last: max(bookings.createdAt) })
      .from(bookings)
      .where(eq(bookings.isDemoData, false)) // les données de démonstration ne comptent pas
      .groupBy(bookings.companyId),
    db
      // updatedAt : rafraîchi quand la session est prolongée à l'usage (createdAt = connexion seule).
      .select({ companyId: companyMembers.companyId, last: max(session.updatedAt) })
      .from(companyMembers)
      .innerJoin(session, eq(session.userId, companyMembers.userId))
      .groupBy(companyMembers.companyId),
    db
      .select({ companyId: companyMembers.companyId, email: userTable.email })
      .from(companyMembers)
      .innerJoin(userTable, eq(userTable.id, companyMembers.userId))
      .where(eq(companyMembers.role, "OWNER"))
      .orderBy(asc(companyMembers.createdAt)),
  ])

  const hasService = new Set(svc.map((r) => r.companyId))
  const hasHours = new Set(hours.map((r) => r.companyId))
  const bookingBy = new Map(bk.map((r) => [r.companyId, r]))
  const sessionBy = new Map(act.map((r) => [r.companyId, r.last]))
  const ownerBy = new Map<number, string>()
  for (const o of owners) if (!ownerBy.has(o.companyId)) ownerBy.set(o.companyId, o.email) // plus ancien

  return comps.map((c) => {
    const b = bookingBy.get(c.id)
    const times = [b?.last ?? null, sessionBy.get(c.id) ?? null].filter((d): d is Date => !!d)
    return {
      companyId: c.id,
      name: c.name,
      createdAt: c.createdAt,
      licensePlan: c.licensePlan,
      status: c.status,
      pageConfigured: hasService.has(c.id) && hasHours.has(c.id),
      firstBookingAt: b?.first ?? null,
      lastActivityAt: times.length ? new Date(Math.max(...times.map((d) => d.getTime()))) : null,
      ownerEmail: ownerBy.get(c.id) ?? null,
    }
  })
}
