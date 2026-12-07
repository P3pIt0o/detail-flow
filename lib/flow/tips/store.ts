import "server-only"

/**
 * L155 — état des astuces et signaux de choix. `companyId` vient TOUJOURS de la session
 * (jamais d'un argument du navigateur) ; chaque requête filtre par `companyId`.
 * Table absente → lecture `null`, écriture `false` (aucune erreur à l'écran).
 */
import { and, eq, gte, lt } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings, flowDebriefs, flowTipsState, services } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import { EMPTY_TIPS_STATE, type TipsState } from "./model"

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])

/** `null` si la table manque ; état par défaut (activé) s'il n'y a pas encore de ligne. */
export async function readTipsState(companyId: number): Promise<TipsState | null> {
  try {
    const [row] = await db.select().from(flowTipsState).where(eq(flowTipsState.companyId, companyId)).limit(1)
    if (!row) return { ...EMPTY_TIPS_STATE }
    return {
      enabled: row.enabled,
      seen: strings(row.seen),
      kept: strings(row.kept),
      dismissedThemes: strings(row.dismissedThemes),
      weekKey: row.weekKey,
      weekTipId: row.weekTipId,
      weekClosed: row.weekClosed,
    }
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

export async function writeTipsState(companyId: number, s: TipsState): Promise<boolean> {
  const values = {
    enabled: s.enabled,
    seen: s.seen,
    kept: s.kept,
    dismissedThemes: s.dismissedThemes,
    weekKey: s.weekKey,
    weekTipId: s.weekTipId,
    weekClosed: s.weekClosed,
    updatedAt: new Date(),
  }
  try {
    await db
      .insert(flowTipsState)
      .values({ companyId, ...values })
      .onConflictDoUpdate({ target: flowTipsState.companyId, set: values })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

/** Soucis des débriefs de l'entreprise entre deux dates (début inclus, fin exclue). */
export async function issueCountsBetween(companyId: number, from: Date, to: Date): Promise<Record<string, number>> {
  try {
    const rows = await db
      .select({ issues: flowDebriefs.issues })
      .from(flowDebriefs)
      .where(and(eq(flowDebriefs.companyId, companyId), gte(flowDebriefs.createdAt, from), lt(flowDebriefs.createdAt, to)))
    const counts: Record<string, number> = {}
    for (const r of rows) for (const k of strings(r.issues)) counts[k] = (counts[k] ?? 0) + 1
    return counts
  } catch (err) {
    if (isMissingRelationError(err)) return {}
    throw err
  }
}

/** Noms des prestations des rendez-vous terminés de l'entreprise depuis une date. */
export async function doneServiceNames(companyId: number, since: Date): Promise<string[]> {
  const rows = await db
    .select({ name: bookingItems.serviceName })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .where(and(eq(bookings.companyId, companyId), eq(bookings.status, "completed"), gte(bookings.createdAt, since)))
    .limit(200)
  return rows.map((r) => r.name)
}

/** Noms des prestations de l'entreprise (supplément déjà présent ?). */
export async function serviceNamesOf(companyId: number): Promise<string[]> {
  const rows = await db.select({ name: services.name }).from(services).where(eq(services.companyId, companyId)).limit(300)
  return rows.map((r) => r.name)
}
