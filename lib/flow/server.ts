import "server-only"
import { eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowProfiles } from "@/lib/db/schema"
import { todayInTimezone } from "@/lib/admin/queries"
import { isMissingRelationError } from "@/lib/leads/server"
import { FLOW_ACTION_KEYS, type FlowActionKey } from "./pack"
import { getFlowPack } from "./packs"
import { buildWeekPlan, withoutReviewed, type FlowContext, type FlowPlanAction } from "./plan"
import { contextFromRaw, flowCountsSql, flowDataSql, profileFromRaw, type FlowCountsRaw, type FlowRaw } from "./query"
import {
  defaultProfile,
  isFlowActionState,
  normalizeStoredProfile,
  rememberAction,
  type FlowActionState,
  type FlowAnswers,
  type FlowProfile,
} from "./types"

/**
 * L125 — Accès base de Flow. `companyId` est TOUJOURS fourni par l'appelant
 * depuis `requireCompanyMember()` (jamais du navigateur) ; chaque requête
 * filtre par ce `companyId`.
 */

export function isFlowActionKey(v: unknown): v is FlowActionKey {
  return typeof v === "string" && (FLOW_ACTION_KEYS as readonly string[]).includes(v)
}

/** Profil Flow du tenant (null si jamais rempli ou migration non appliquée). */
export async function getFlowProfile(companyId: number): Promise<FlowProfile | null> {
  try {
    const rows = await db.select().from(flowProfiles).where(eq(flowProfiles.companyId, companyId)).limit(1)
    return rows[0] ? normalizeStoredProfile(rows[0]) : null
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

/**
 * Crée ou met à jour la ligne du tenant (une seule par entreprise).
 * Renvoie false si la migration `flow_profiles` n'est pas encore appliquée
 * (l'appelant affiche un message au lieu d'une erreur 500).
 */
async function upsert(companyId: number, values: Partial<typeof flowProfiles.$inferInsert>): Promise<boolean> {
  const now = new Date()
  try {
    await db
      .insert(flowProfiles)
      .values({ companyId, ...values, updatedAt: now })
      .onConflictDoUpdate({ target: flowProfiles.companyId, set: { ...values, updatedAt: now } })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

export async function saveFlowAnswers(companyId: number, answers: FlowAnswers): Promise<boolean> {
  return upsert(companyId, {
    stage: answers.stage,
    blockers: answers.blockers,
    channels: answers.channels,
    permissions: answers.permissions,
    answeredAt: new Date(),
  })
}

export async function saveFlowAction(
  companyId: number,
  key: FlowActionKey,
  state: FlowActionState,
  now = new Date(),
): Promise<boolean> {
  if (!isFlowActionKey(key) || !isFlowActionState(state)) throw new Error("Action Flow inconnue.")
  return rememberFlowEntry(companyId, key, state, now)
}

/**
 * Ajoute une entrée au suivi du tenant (action, présentation vue, report) sans écraser
 * les autres (fusion en base). Ligne créée : réponses par défaut, comme sans profil.
 * L'appelant fournit une clé déjà validée.
 */
export async function rememberFlowEntry(
  companyId: number,
  key: string,
  state: FlowActionState,
  now = new Date(),
): Promise<boolean> {
  // L151 : « pas maintenant » d'affilée allonge le délai ; on relit le report précédent (même tenant).
  const prev = state === "later" ? ((await getFlowProfile(companyId))?.actions ?? {}) : {}
  return writeEntry(companyId, { [key]: rememberAction(prev, key, state, now)[key] }, now)
}

/** L151 — date et événement du dernier passage d'un type de proposition en tête (`front:<type>`). */
export async function rememberFlowFront(companyId: number, type: string, ev: string, now = new Date()): Promise<boolean> {
  return writeEntry(companyId, { [`front:${type}`]: { state: "done", at: now.toISOString(), ev } }, now)
}

async function writeEntry(companyId: number, entry: Record<string, unknown>, now: Date): Promise<boolean> {
  const { stage, blockers, channels, permissions } = defaultProfile()
  try {
    await db
      .insert(flowProfiles)
      .values({ companyId, stage, blockers, channels, permissions, actions: entry, updatedAt: now })
      .onConflictDoUpdate({
        target: flowProfiles.companyId,
        set: { actions: sql`${flowProfiles.actions} || ${JSON.stringify(entry)}::jsonb`, updatedAt: now },
      })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

export async function saveFlowHelpEnabled(companyId: number, enabled: boolean): Promise<boolean> {
  return upsert(companyId, { helpEnabled: enabled === true })
}

export type FlowPageData = {
  profile: FlowProfile | null
  context: FlowContext
  plan: FlowPlanAction[]
}

/** Données de la page /admin/flow : UNE requête, filtrée par companyId. */
export async function loadFlowPage(
  companyId: number,
  o: { timezone: string | null | undefined; fallbackName: string; now?: Date; reviewed?: ReadonlySet<string> },
): Promise<FlowPageData | null> {
  const now = o.now ?? new Date()
  let tz = o.timezone || "Europe/Paris"
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: tz })
  } catch {
    tz = "Europe/Paris"
  }
  const today = todayInTimezone(tz, now)
  let row: { flow: FlowRaw; counts: FlowCountsRaw }
  try {
    const result = await db.execute(
      sql`select ${flowDataSql(companyId, today)} as flow, ${flowCountsSql(companyId)} as counts`,
    )
    row = (result as unknown as { rows: { flow: FlowRaw; counts: FlowCountsRaw }[] }).rows[0]
  } catch (err) {
    // Migration non appliquée : la page affiche un message neutre, sans erreur.
    if (isMissingRelationError(err)) return null
    throw err
  }
  const profile = profileFromRaw(row.flow)
  // L151 : l'avis n'est proposé qu'aux clients qui n'ont pas déjà reçu de demande.
  const context = withoutReviewed(contextFromRaw(row.flow, row.counts, today, o.fallbackName), o.reviewed ?? new Set())
  const plan = buildWeekPlan(profile ?? defaultProfile(), context, getFlowPack(), now)
  return { profile, context, plan }
}
