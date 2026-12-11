import "server-only"

/**
 * L129 — Accès base de la mémoire de Flow. `companyId` vient TOUJOURS de la
 * session (actions) ou de la table elle-même (passe planifiée), jamais du
 * navigateur ; chaque requête filtre par lui. Table absente → lecture `null`,
 * écriture `false` (l'écran reste masqué, jamais d'erreur 500).
 */
import { eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowMemory } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import { getFlowDailyPack, getFlowPack } from "../packs"
import type { FlowProfile } from "../types"
import { normalizeMemory, renderBrain, summarizeMemory, type FlowMemory } from "./model"

function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

/** Mis en cache seulement quand la migration est là (une table ne disparaît pas). */
let memoryReady = false

/** Tests seulement : oublie le cache (base remplacée). */
export function resetFlowMemoryReadyCache(): void {
  memoryReady = false
}

/** Les trois tables de L129 existent-elles (migration appliquée) ? */
export async function flowMemoryReady(): Promise<boolean> {
  if (memoryReady) return true
  try {
    const res = await db.execute(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = ANY(current_schemas(false))
        AND table_name IN ('flow_memory', 'flow_proposals', 'flow_debriefs')`)
    memoryReady = rowsOf(res).length === 3
    return memoryReady
  } catch {
    return false
  }
}

/** Mémoire du tenant (défauts si aucune ligne) ; `null` si la table manque. */
export async function getMemory(companyId: number): Promise<FlowMemory | null> {
  try {
    const [row] = await db.select().from(flowMemory).where(eq(flowMemory.companyId, companyId)).limit(1)
    return normalizeMemory(row ?? null)
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

/** Ligne de profil lisible pour le cerveau (libellés du pack, aucune donnée sensible). */
export function profileLine(profile: FlowProfile | null): string {
  if (!profile?.answeredAt) return ""
  const p = getFlowPack()
  return [p.stages[profile.stage], ...profile.blockers.map((b) => p.blockers[b])].filter(Boolean).join(". ")
}

export function brainOf(m: FlowMemory, profile: FlowProfile | null): string {
  const pack = getFlowDailyPack()
  return renderBrain(m, profileLine(profile), { ...pack.brainLabels, topic: (k) => (pack.topics as Record<string, { label: string }>)[k]?.label ?? k })
}

/** Enregistre la mémoire (résumé hebdomadaire par règles au passage) et son cerveau Markdown. */
export async function saveMemory(companyId: number, memory: FlowMemory, profile: FlowProfile | null, now = new Date()): Promise<boolean> {
  const m = summarizeMemory(memory, now)
  const values = {
    enabled: m.enabled,
    activatedAt: m.activatedAt ? new Date(m.activatedAt) : null,
    briefTime: m.briefTime,
    smsEnabled: m.smsEnabled,
    rules: m.rules,
    topics: m.topics,
    asked: m.asked,
    outcomes: m.outcomes,
    notes: m.notes,
    brain: brainOf(m, profile),
    summarizedAt: m.summarizedAt ? new Date(m.summarizedAt) : null,
    updatedAt: now,
  }
  try {
    await db
      .insert(flowMemory)
      .values({ companyId, ...values })
      .onConflictDoUpdate({ target: flowMemory.companyId, set: values })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

/** Lit, transforme et enregistre la mémoire du tenant. `null` si la table manque. */
export async function updateMemory(
  companyId: number,
  profile: FlowProfile | null,
  fn: (m: FlowMemory) => FlowMemory,
  now = new Date(),
): Promise<FlowMemory | null> {
  const current = await getMemory(companyId)
  if (!current) return null
  const next = fn(current)
  return (await saveMemory(companyId, next, profile, now)) ? next : null
}

/**
 * Réserve atomiquement un échange libre pour (entreprise, jour local).
 * true seulement si le plafond du jour n'est pas atteint.
 */
export async function claimTurn(companyId: number, day: string, max: number): Promise<boolean> {
  if (!(max > 0)) return false
  try {
    const rows = await db
      .insert(flowMemory)
      .values({ companyId, turnsDay: day, turnsCount: 1 })
      .onConflictDoUpdate({
        target: flowMemory.companyId,
        set: {
          turnsCount: sql`CASE WHEN ${flowMemory.turnsDay} = ${day} THEN ${flowMemory.turnsCount} + 1 ELSE 1 END`,
          turnsDay: day,
        },
        setWhere: sql`${flowMemory.turnsDay} IS DISTINCT FROM ${day} OR ${flowMemory.turnsCount} < ${max}`,
      })
      .returning({ id: flowMemory.id })
    return rows.length > 0
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

/** Entreprises dont le point du jour est activé (passe planifiée). */
export async function listEnabledMemories(): Promise<Array<{ companyId: number; memory: FlowMemory }>> {
  const rows = await db.select().from(flowMemory).where(eq(flowMemory.enabled, true))
  return rows.map((r) => ({ companyId: r.companyId, memory: normalizeMemory(r) }))
}
