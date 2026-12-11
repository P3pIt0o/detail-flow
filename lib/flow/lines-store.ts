import "server-only"

/**
 * L156 — lecture et écriture des lignes de réglage. `companyId` vient de la session (action appelante).
 * Aucune table propre : chaque ligne écrit dans le réglage que son moteur d'envoi lit déjà.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { outreachDomain } from "@/lib/brand"
import { getFlowSettings, rowsOf } from "@/lib/flow/automation/store"
import { AUTOMATIONS_FEATURE, automationSchemaReady, getRules } from "@/lib/automations/store"
import { saveAutomationRule } from "@/lib/automations/service"
import { applyMode } from "@/lib/flow/agent/apply-mode"
import { PROSPECTING_SOON } from "@/lib/flow/agent/settings"
import { saveExtraMode } from "@/lib/flow/agent/settings-store"
import { configuredRhythmCents } from "@/lib/flow/engine/rhythm"
import { saveGapSettings } from "@/lib/flow/gaps/store"
import { isConsoEnabled, setConsoEnabled } from "@/lib/flow/conso-store"
import { PRODUCTS_FEATURE } from "@/lib/flow/store"
import { cancelFlowPosts } from "@/lib/flow/social/store"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { flowSchemaReady as callsReady, getFlowSettings as getCallSettings } from "@/lib/flow/calls-store"
import { autoYesQuestions } from "@/lib/flow/calls"
import { getFlowProfile } from "@/lib/flow/server"
import { getMemory } from "@/lib/flow/memory/store"
import { resolveTenantReviewLink } from "@/lib/notifications/review-resolver"
import {
  LINE_LABELS,
  customLines,
  isPreset,
  lineStates,
  nextCustom,
  presetPlan,
  setupPlan,
  type Line,
  type LineKey,
  type LineState,
  type LinesInput,
  type Preset,
  type SetupAnswers,
} from "./lines"

export type LinesView = {
  lines: Record<LineKey, Line>
  preset: Preset | null
  custom: LineKey[]
  paused: boolean
  setupDone: boolean
}

export type LineResult = { ok: boolean; error?: string }

async function agentRow(companyId: number): Promise<{ modes: Record<string, unknown>; paused: boolean }> {
  const res = await db.execute(sql`SELECT modes, paused FROM flow_agent_settings WHERE "companyId" = ${companyId}`)
  const r = rowsOf<{ modes: Record<string, unknown> | null; paused: boolean }>(res)[0]
  return { modes: r?.modes ?? {}, paused: r?.paused === true }
}

export async function patchModes(companyId: number, patch: Record<string, unknown>): Promise<void> {
  await db.execute(sql`INSERT INTO flow_agent_settings ("companyId") VALUES (${companyId}) ON CONFLICT ("companyId") DO NOTHING`)
  await db.execute(sql`
    UPDATE flow_agent_settings SET modes = modes || ${JSON.stringify(patch)}::jsonb, updated_at = now()
    WHERE "companyId" = ${companyId}`)
}

/** Chemins qui écrivent seuls au client après une visite (avis, prochain rendez-vous). */
async function visitInputs(companyId: number): Promise<{ review: LinesInput["review"]; nextBookingAuto: boolean }> {
  const [row, calls, profile, memory, allowed, link] = await Promise.all([
    db.execute(sql`SELECT review_request_enabled AS on FROM settings WHERE "companyId" = ${companyId} LIMIT 1`).catch(() => ({ rows: [] })),
    callsReady()
      .then((ready) => (ready ? getCallSettings(companyId) : null))
      .catch(() => null),
    getFlowProfile(companyId).catch(() => null),
    getMemory(companyId).catch(() => null),
    canUseFeature(companyId, "review_requests").catch(() => false),
    // Lecture en échec : ne rien affirmer sur le lien.
    resolveTenantReviewLink(companyId)
      .then((url) => Boolean(url))
      .catch(() => true),
  ])
  const autoYes: string[] = calls?.enabled ? autoYesQuestions(calls) : []
  return {
    review: {
      setting: rowsOf<{ on: boolean }>(row)[0]?.on === true,
      autoAnswer: allowed && autoYes.includes("review"),
      dailyPermission: allowed && Boolean(memory?.enabled) && Boolean(profile?.permissions.reviews),
      allowed,
      link,
    },
    nextBookingAuto: autoYes.includes("next_booking"),
  }
}

/** Suppose les tables L130 et L137 présentes (vérifié par l'appelant). */
export async function loadLines(companyId: number): Promise<LinesView> {
  const advanced = await automationSchemaReady()
  const [agent, flow, rules, automationsAllowed, visits, stockOn, profile] = await Promise.all([
    agentRow(companyId),
    getFlowSettings(companyId),
    advanced ? getRules(companyId) : Promise.resolve([]),
    advanced ? canUseFeature(companyId, AUTOMATIONS_FEATURE).catch(() => false) : Promise.resolve(false),
    visitInputs(companyId),
    canUseFeature(companyId, PRODUCTS_FEATURE)
      .then((ok) => (ok ? isConsoEnabled(companyId) : false))
      .catch(() => false),
    getFlowProfile(companyId).catch(() => null),
  ])
  return {
    lines: lineStates({
      flow,
      rules: Object.fromEntries(rules.map((r) => [r.type, r.enabled])),
      automationsAllowed,
      stored: agent.modes,
      ...visits,
      stockOn,
      prospectingAllowed: profile?.permissions.prospecting === true,
      prospectingSoon: !outreachDomain(),
      instagramSoon: !isSocialPublishingConfigured(),
    }),
    preset: isPreset(agent.modes.preset) ? agent.modes.preset : null,
    custom: customLines(agent.modes.custom),
    paused: agent.paused,
    setupDone: agent.modes.setupDone === true,
  }
}

/** Active ou coupe une règle L91 en gardant son délai et son texte. */
async function setRule(companyId: number, type: "maintenance" | "inactive" | "quote" | "thanks", enabled: boolean): Promise<LineResult> {
  const ready = await automationSchemaReady()
  if (!ready) return enabled ? { ok: false, error: "Bientôt disponible." } : { ok: true }
  const current = (await getRules(companyId)).find((r) => r.type === type)
  if (!enabled && !current?.enabled) return { ok: true }
  return saveAutomationRule(companyId, { type, enabled, delay: current?.delay ?? null, body: current?.body ?? null })
}

const FOLLOWUP_RULES = ["maintenance", "inactive"] as const

/**
 * Les règles L91 envoient seules : « Me demande » et « Arrêté » les coupent (délais et textes conservés) et
 * notent lesquelles étaient actives, pour que « Tout seul » les réactive.
 */
async function switchFollowupRules(companyId: number, auto: boolean): Promise<LineResult> {
  const { modes } = await agentRow(companyId)
  const paused = FOLLOWUP_RULES.filter((t) => Array.isArray(modes.l91Paused) && modes.l91Paused.includes(t))
  if (auto) {
    if (paused.length === 0 || !(await canUseFeature(companyId, AUTOMATIONS_FEATURE))) return { ok: true }
    for (const type of paused) {
      const r = await setRule(companyId, type, true)
      if (!r.ok) return r
    }
    await patchModes(companyId, { l91Paused: [] })
    return { ok: true }
  }
  const rules = (await automationSchemaReady()) ? await getRules(companyId) : []
  const active = FOLLOWUP_RULES.filter((t) => rules.some((r) => r.type === t && r.enabled))
  if (active.length === 0) return { ok: true }
  // Noté AVANT la coupure : un échec à mi-chemin ne perd rien.
  await patchModes(companyId, { l91Paused: [...new Set([...paused, ...active])] })
  for (const type of active) {
    const r = await setRule(companyId, type, false)
    if (!r.ok) return r
  }
  return { ok: true }
}

async function writeLine(companyId: number, key: LineKey, state: LineState): Promise<LineResult> {
  switch (key) {
    case "followups": {
      const rules = await switchFollowupRules(companyId, state === "auto")
      if (!rules.ok) return rules
      const r = await applyMode(companyId, "followups", state)
      // L153 : quitter « Tout seul » retire aussi l'accord de la relance au rythme (il ne revient pas par un mode).
      if (r.ok) await patchModes(companyId, state === "auto" ? { absents: state } : { absents: state, rhythm: state })
      return r
    }
    case "reviews":
    case "weather":
      return applyMode(companyId, key, state)
    case "instagram": {
      if (state === "auto" && !isSocialPublishingConfigured()) return { ok: false, error: COMING_SOON }
      const r = await applyMode(companyId, key, state)
      if (r.ok && state !== "auto") await cancelFlowPosts(companyId)
      return r
    }
    case "prospecting":
      if (state === "auto" && !outreachDomain()) return { ok: false, error: PROSPECTING_SOON }
      return applyMode(companyId, key, state)
    case "gaps":
      return (await saveGapSettings(companyId, { mode: state })).ok ? { ok: true } : { ok: false, error: "Choix invalide." }
    case "quote":
    case "thanks": {
      if (state !== "off" && !(await canUseFeature(companyId, AUTOMATIONS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
      const r = await setRule(companyId, key, state === "auto")
      if (r.ok) await patchModes(companyId, { [key]: state })
      // Ligne arrêtée : ses propositions en attente sont retirées (sinon elles occuperaient la file pour toujours).
      if (r.ok && state === "off" && (await automationSchemaReady())) {
        await db.execute(sql`
          UPDATE automation_sends SET status = 'dismissed', reason = 'line_off', updated_at = now()
          WHERE type = ${key} AND "companyId" = ${companyId} AND status = 'proposed'`)
      }
      return r
    }
    case "stock": {
      if (!(await canUseFeature(companyId, PRODUCTS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
      if (!(await setConsoEnabled(companyId, state === "auto"))) return { ok: false, error: "Bientôt disponible." }
      // L153 : le choix reste noté.
      await patchModes(companyId, { products: state })
      return { ok: true }
    }
  }
}

/** Choix d'une ligne par le gérant : elle devient « personnalisée » si elle diffère du mode. */
export async function setLine(companyId: number, key: LineKey, state: LineState): Promise<LineResult> {
  if (key === "stock" && state === "ask") return { ok: false, error: "Choix invalide." }
  const r = await writeLine(companyId, key, state)
  if (!r.ok) return r
  // L153 : seul le toucher du gérant sur CETTE ligne autorise la relance au rythme à partir seule, avec la
  // réduction affichée à ce moment-là. Ni un mode ni la mise en route (qui passent par `writeLines`).
  if (key === "followups" && state === "auto") {
    await saveExtraMode(companyId, "rhythm", "auto", await configuredRhythmCents(companyId))
  }
  const { modes } = await agentRow(companyId)
  const preset = isPreset(modes.preset) ? modes.preset : null
  await patchModes(companyId, { custom: nextCustom(customLines(modes.custom), preset, key, state) })
  return r
}

/**
 * Règle plusieurs lignes ; une ligne refusée (formule, lien d'avis absent) reste telle quelle.
 * `skipLocked` (mise en route) : les lignes hors formule n'ont pas été annoncées, elles sont ignorées sans message.
 */
async function writeLines(companyId: number, plan: Array<[LineKey, LineState]>, skipLocked = false): Promise<string[]> {
  const before = (await loadLines(companyId)).lines
  const errors: string[] = []
  for (const [key, state] of plan) {
    // Écrite même si l'écran affiche déjà cet état : le choix enregistré bloque les chemins automatiques.
    const line = before[key]
    // Formule sans le droit : la ligne est verrouillée et arrêtée, rien à signaler pour « Arrêté ».
    if (line.locked && (skipLocked || state === "off")) continue
    if (line.soon && state === "auto") continue
    const r = await writeLine(companyId, key, state)
    if (!r.ok) errors.push(`${LINE_LABELS[key]} : ${r.error ?? "choix refusé."}`)
  }
  return errors
}

export async function applyPreset(companyId: number, preset: Preset): Promise<{ ok: boolean; errors: string[] }> {
  const { modes } = await agentRow(companyId)
  const errors = await writeLines(companyId, presetPlan(preset, customLines(modes.custom)))
  await patchModes(companyId, { preset })
  return { ok: true, errors }
}

/** Mise en route : `null` = « Passer », aucun réglage ne change. */
export async function finishSetup(companyId: number, answers: SetupAnswers | null): Promise<{ ok: boolean; errors: string[] }> {
  let errors: string[] = []
  if (answers) {
    const plan = setupPlan(answers)
    errors = await writeLines(companyId, plan.lines, true)
    // « Non » aux clients : aucun mode, mais les réponses clients pros et Instagram restent protégées.
    let custom: LineKey[] = plan.preset ? [] : ["prospecting", "instagram"]
    for (const [key, state] of plan.lines) custom = plan.preset ? nextCustom(custom, plan.preset, key, state) : custom
    await patchModes(companyId, { preset: plan.preset, custom })
  }
  await patchModes(companyId, { setupDone: true })
  return { ok: true, errors }
}
