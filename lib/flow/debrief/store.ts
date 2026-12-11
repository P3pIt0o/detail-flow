import "server-only"

/**
 * L129 — Débriefs de fin de visite. `companyId` vient TOUJOURS de la session ;
 * la réservation est re-vérifiée par l'appelant (appartient au tenant, hors
 * démonstration). Table absente → lecture vide, écriture `false`.
 */
import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowDebriefs, flowVisitDurations } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import type { DebriefInput } from "./model"

export async function saveDebrief(companyId: number, bookingId: number, d: DebriefInput): Promise<boolean> {
  const values = { duration: d.duration, issues: d.issues, note: d.note, updatedAt: new Date() }
  try {
    await db
      .insert(flowDebriefs)
      .values({ companyId, bookingId, ...values })
      .onConflictDoUpdate({ target: [flowDebriefs.companyId, flowDebriefs.bookingId], set: values })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

export async function getDebrief(companyId: number, bookingId: number): Promise<DebriefInput | null> {
  try {
    const [row] = await db
      .select({ duration: flowDebriefs.duration, issues: flowDebriefs.issues, note: flowDebriefs.note })
      .from(flowDebriefs)
      .where(and(eq(flowDebriefs.companyId, companyId), eq(flowDebriefs.bookingId, bookingId)))
      .limit(1)
    if (!row) return null
    return {
      duration: row.duration === "longer" || row.duration === "shorter" ? row.duration : "as_planned",
      issues: Array.isArray(row.issues) ? row.issues.filter((x): x is string => typeof x === "string") : [],
      note: row.note,
    }
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

/** L141 — minutes réellement passées (`null` les retire) ; `false` si la table manque. */
export async function saveVisitMinutes(companyId: number, bookingId: number, minutes: number | null): Promise<boolean> {
  try {
    if (minutes == null) {
      await db.delete(flowVisitDurations).where(and(eq(flowVisitDurations.companyId, companyId), eq(flowVisitDurations.bookingId, bookingId)))
      return true
    }
    const values = { minutes, updatedAt: new Date() }
    await db
      .insert(flowVisitDurations)
      .values({ companyId, bookingId, ...values })
      .onConflictDoUpdate({ target: [flowVisitDurations.companyId, flowVisitDurations.bookingId], set: values })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

export async function getVisitMinutes(companyId: number, bookingId: number): Promise<number | null> {
  try {
    const [row] = await db
      .select({ minutes: flowVisitDurations.minutes })
      .from(flowVisitDurations)
      .where(and(eq(flowVisitDurations.companyId, companyId), eq(flowVisitDurations.bookingId, bookingId)))
      .limit(1)
    return row?.minutes ?? null
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

/** Parmi ces réservations du tenant, celles qui n'ont pas encore de débrief ([] si la table manque). */
export async function missingDebriefs(companyId: number, bookingIds: number[]): Promise<number[]> {
  const ids = bookingIds.filter((x) => Number.isSafeInteger(x) && x > 0)
  if (ids.length === 0) return []
  try {
    const rows = await db
      .select({ bookingId: flowDebriefs.bookingId })
      .from(flowDebriefs)
      .where(and(eq(flowDebriefs.companyId, companyId), inArray(flowDebriefs.bookingId, ids)))
    const done = new Set(rows.map((r) => r.bookingId))
    return ids.filter((x) => !done.has(x))
  } catch (err) {
    if (isMissingRelationError(err)) return []
    throw err
  }
}
