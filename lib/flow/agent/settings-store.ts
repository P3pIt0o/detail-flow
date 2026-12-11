import "server-only"

/** L137 — accès base des réglages de Flow. Chaque requête d'une entreprise filtre par `companyId`. */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { getFlowSettings, rowsOf, saveFlowSetting } from "@/lib/flow/automation/store"
import {
  isAutomationKey,
  isAutomationMode,
  isKnobKey,
  isKnobValue,
  normalizeKnobs,
  resolveModes,
  type AutomationKey,
  type AutomationMode,
  type AutomationModes,
  type KnobKey,
  type Knobs,
} from "./settings"

export const AGENT_TABLES = ["flow_agent_settings", "flow_week_plans", "flow_outreach", "flow_outreach_opt_outs", "flow_reschedules"]

/** Les tables L137 existent-elles ? Erreur de lecture = non (rien ne part). */
export async function agentSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name IN (${sql.join(AGENT_TABLES.map((t) => sql`${t}`), sql`, `)})`)
    return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0) === AGENT_TABLES.length
  } catch {
    return false
  }
}

const isMissingTable = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string } } | null
  return (x?.code ?? x?.cause?.code) === "42P01"
}

/**
 * Entreprises en pause. Migration absente : aucune (comportement d'avant L137).
 * Toute autre erreur remonte : l'appelant n'envoie rien sans savoir.
 */
export async function pausedCompanyIds(): Promise<Set<number>> {
  try {
    const res = await db.execute(sql`SELECT "companyId" AS id FROM flow_agent_settings WHERE paused`)
    return new Set(rowsOf<{ id: number }>(res).map((r) => Number(r.id)))
  } catch (e) {
    if (isMissingTable(e)) return new Set()
    throw e
  }
}

export async function isPaused(companyId: number): Promise<boolean> {
  return (await pausedCompanyIds()).has(companyId)
}

/** Pause et choix explicites faits sur l'écran L137 (rien tant que la migration est absente). */
export async function agentGate(companyId: number): Promise<{ paused: boolean; chosen: Partial<Record<AutomationKey | "absents", AutomationMode>> }> {
  try {
    const res = await db.execute(sql`SELECT modes, paused FROM flow_agent_settings WHERE "companyId" = ${companyId}`)
    const row = rowsOf<{ modes: Partial<Record<AutomationKey, AutomationMode>>; paused: boolean }>(res)[0]
    return { paused: row?.paused === true, chosen: row?.modes ?? {} }
  } catch (e) {
    if (isMissingTable(e)) return { paused: false, chosen: {} }
    throw e
  }
}

/** `rhythmAuto` : accord propre à la relance de rythme (L153), l'ancien accord d'envoi L130 ne la couvre pas. */
export type AgentSettings ={ paused: boolean; modes: AutomationModes; knobs: Knobs; autoOfferAnswered: boolean; rhythmAuto?: boolean; rhythmCents?: number }

/** `prospectingAllowed` : autorisation du questionnaire L125, lue par l'appelant. Suppose la migration appliquée. */
export async function getAgentSettings(companyId: number, prospectingAllowed: boolean): Promise<AgentSettings> {
  const [res, legacy, review] = await Promise.all([
    db.execute(sql`SELECT modes, knobs, paused, auto_offer_answered FROM flow_agent_settings WHERE "companyId" = ${companyId}`),
    getFlowSettings(companyId),
    db.execute(sql`SELECT review_request_enabled AS on FROM settings WHERE "companyId" = ${companyId} LIMIT 1`).catch(() => ({ rows: [] })),
  ])
  const row = rowsOf<{ modes: Record<string, unknown>; knobs: Record<string, unknown>; paused: boolean; auto_offer_answered: boolean }>(res)[0]
  const modes = resolveModes(row?.modes ?? {}, {
    ...legacy,
    reviewRequestEnabled: rowsOf<{ on: boolean }>(review)[0]?.on === true,
    prospectingAllowed,
  })
  return {
    paused: row?.paused === true,
    autoOfferAnswered: row?.auto_offer_answered === true,
    knobs: normalizeKnobs(row?.knobs),
    rhythmAuto: modes.followups === "auto" && row?.modes?.rhythm === "auto",
    rhythmCents: Number(row?.modes?.rhythmCents) || 0,
    modes,
  }
}

/**
 * L153 — choix propres à une ligne sans réglage historique (relance de rythme, produits).
 * `rhythmCents` : réduction acceptée avec la relance de rythme ; rien de plus élevé ne part seul.
 */
export async function saveExtraMode(companyId: number, key: "rhythm" | "products", mode: AutomationMode, rhythmCents = 0): Promise<void> {
  if (!isAutomationMode(mode)) return
  await ensureRow(companyId)
  const value = key === "rhythm" ? { rhythm: mode, rhythmCents } : { products: mode }
  await db.execute(sql`
    UPDATE flow_agent_settings SET modes = modes || ${JSON.stringify(value)}::jsonb, updated_at = now()
    WHERE "companyId" = ${companyId}`)
}

async function ensureRow(companyId: number): Promise<void> {
  await db.execute(sql`INSERT INTO flow_agent_settings ("companyId") VALUES (${companyId}) ON CONFLICT ("companyId") DO NOTHING`)
}

/**
 * Enregistre un mode. Le DROIT de formule des demandes d'avis automatiques est
 * vérifié par l'appelant (action serveur) avant d'arriver ici.
 */
export async function saveMode(companyId: number, key: AutomationKey, mode: AutomationMode): Promise<{ ok: boolean }> {
  if (!isAutomationKey(key) || !isAutomationMode(mode)) return { ok: false }
  await ensureRow(companyId)
  await db.execute(sql`
    UPDATE flow_agent_settings SET modes = modes || ${JSON.stringify({ [key]: mode })}::jsonb, updated_at = now()
    WHERE "companyId" = ${companyId}`)
  if (key === "weather") await saveFlowSetting(companyId, "weather", mode !== "off")
  if (key === "followups") {
    await saveFlowSetting(companyId, "followups", mode !== "off")
    await saveFlowSetting(companyId, "autoSend", mode === "auto")
  }
  if (key === "reviews") {
    await db.execute(sql`UPDATE settings SET review_request_enabled = ${mode === "auto"}, "updatedAt" = now() WHERE "companyId" = ${companyId}`)
  }
  return { ok: true }
}

export async function saveKnob(companyId: number, key: KnobKey, value: number): Promise<{ ok: boolean }> {
  if (!isKnobKey(key) || !isKnobValue(key, value)) return { ok: false }
  await ensureRow(companyId)
  await db.execute(sql`
    UPDATE flow_agent_settings SET knobs = knobs || ${JSON.stringify({ [key]: value })}::jsonb, updated_at = now()
    WHERE "companyId" = ${companyId}`)
  return { ok: true }
}

export async function setPaused(companyId: number, paused: boolean): Promise<{ ok: boolean }> {
  await ensureRow(companyId)
  await db.execute(sql`UPDATE flow_agent_settings SET paused = ${paused === true}, updated_at = now() WHERE "companyId" = ${companyId}`)
  return { ok: true }
}

export async function answerAutoOffer(companyId: number): Promise<void> {
  await ensureRow(companyId)
  await db.execute(sql`UPDATE flow_agent_settings SET auto_offer_answered = true, updated_at = now() WHERE "companyId" = ${companyId}`)
}
