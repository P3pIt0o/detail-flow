import "server-only"

/**
 * L141 — État des bilans et historique des changements. `companyId` vient TOUJOURS
 * de la session ; chaque requête filtre par lui. Tables absentes → lecture neutre.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowBilanState, flowPriceChanges } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import { BILAN_KEYS, defaultBilanState, isBilanKey, type BilanState } from "./model"

/** Les trois tables de L141 existent-elles (migration appliquée) ? */
export async function bilanTablesReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = ANY(current_schemas(false))
        AND table_name IN ('flow_price_changes', 'flow_bilan_state', 'flow_visit_durations')`)
    return ((res as { rows?: unknown[] }).rows ?? []).length === 3
  } catch {
    return false
  }
}

export function normalizeState(row: { muted?: unknown; answers?: unknown; seen?: unknown } | null | undefined): BilanState {
  const s = defaultBilanState()
  if (!row) return s
  if (Array.isArray(row.muted)) s.muted = row.muted.filter(isBilanKey)
  for (const [k, v] of Object.entries((row.answers ?? {}) as Record<string, BilanState["answers"][string]>)) {
    if (v && (v.answer === "accepted" || v.answer === "refused") && typeof v.at === "string") s.answers[k] = v
  }
  const seen = (row.seen ?? {}) as Record<string, unknown>
  for (const k of BILAN_KEYS) if (typeof seen[k] === "string") s.seen[k] = seen[k] as string
  return s
}

export async function getBilanState(companyId: number): Promise<BilanState> {
  try {
    const [row] = await db.select().from(flowBilanState).where(eq(flowBilanState.companyId, companyId)).limit(1)
    return normalizeState(row)
  } catch (err) {
    if (isMissingRelationError(err)) return defaultBilanState()
    throw err
  }
}

/** Modifie l'état sous verrou (deux gestes rapprochés ne s'écrasent pas) ; `false` si la table manque. */
export async function updateBilanState(companyId: number, change: (s: BilanState) => BilanState): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      await tx.insert(flowBilanState).values({ companyId }).onConflictDoNothing()
      const [row] = await tx.select().from(flowBilanState).where(eq(flowBilanState.companyId, companyId)).for("update")
      await tx
        .update(flowBilanState)
        .set({ ...change(normalizeState(row)), updatedAt: new Date() })
        .where(eq(flowBilanState.companyId, companyId))
    })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

/** Changements encore annulables, du plus récent au plus ancien. */
export async function listPriceChanges(companyId: number) {
  try {
    return await db
      .select()
      .from(flowPriceChanges)
      .where(and(eq(flowPriceChanges.companyId, companyId), isNull(flowPriceChanges.undoneAt)))
      .orderBy(desc(flowPriceChanges.id))
      .limit(5)
  } catch (err) {
    if (isMissingRelationError(err)) return []
    throw err
  }
}
