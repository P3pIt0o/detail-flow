/**
 * L125 — Flow : types, valeurs autorisées et réglages par défaut.
 *
 * Fichier PUR (aucune base, aucun réseau) et SANS mot de métier : les libellés
 * affichés viennent du pack métier (`getFlowPack()`). Toute valeur reçue du
 * navigateur est validée ici ; une valeur inconnue est refusée.
 */

export const FLOW_STAGES = ["starting", "regular", "growing"] as const
export type FlowStage = (typeof FLOW_STAGES)[number]

export const FLOW_BLOCKERS = ["find_clients", "pricing", "no_shows", "phone_time", "reviews", "admin"] as const
export type FlowBlocker = (typeof FLOW_BLOCKERS)[number]

/** `partners` = entreprises locales qui confient du travail (libellé dans le pack). */
export const FLOW_CHANNELS = ["partners", "companies", "google", "instagram", "linkedin", "word_of_mouth"] as const
export type FlowChannel = (typeof FLOW_CHANNELS)[number]

export const FLOW_PERMISSIONS = [
  "suggestions",
  "followups",
  "prospecting",
  "reviews",
  "prospect_emails",
  "social",
] as const
export type FlowPermission = (typeof FLOW_PERMISSIONS)[number]

/** Toujours actif, non modifiable. */
export const FLOW_ALWAYS_ON: readonly FlowPermission[] = ["suggestions"]
/** Affichés « bientôt », jamais activables dans ce lot. */
export const FLOW_SOON: readonly FlowPermission[] = ["prospect_emails", "social"]

export type FlowPermissions = Record<FlowPermission, boolean>

export const FLOW_ACTION_STATES = ["done", "later", "dismissed"] as const
export type FlowActionState = (typeof FLOW_ACTION_STATES)[number]

/** Délai avant qu'une action revienne dans le plan (fiche, décision du 29/11) : « faite » 7 jours, « plus tard » 1 jour, « pas pour moi » 14 jours. */
export const FLOW_ACTION_COOLDOWN_DAYS: Record<FlowActionState, number> = {
  done: 7,
  later: 1,
  dismissed: 14,
}

export type FlowActionMemory = Record<string, { state: FlowActionState; at: string }>

export type FlowProfile = {
  stage: FlowStage
  blockers: FlowBlocker[]
  channels: FlowChannel[]
  permissions: FlowPermissions
  actions: FlowActionMemory
  helpEnabled: boolean
  /** null = questionnaire jamais rempli. */
  answeredAt: string | null
}

/* ------------------------------ Type guards ------------------------------ */

const isIn =
  <T extends string>(list: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === "string" && (list as readonly string[]).includes(v)

export const isFlowStage = isIn(FLOW_STAGES)
export const isFlowBlocker = isIn(FLOW_BLOCKERS)
export const isFlowChannel = isIn(FLOW_CHANNELS)
export const isFlowPermission = isIn(FLOW_PERMISSIONS)
export const isFlowActionState = isIn(FLOW_ACTION_STATES)

/* ------------------------------- Défauts --------------------------------- */

/** Canaux pré-cochés selon le profil (Flow coche ce qui convient). */
export function defaultChannels(stage: FlowStage): FlowChannel[] {
  if (stage === "regular") return ["google", "word_of_mouth", "instagram"]
  if (stage === "growing") return ["partners", "companies", "linkedin"]
  return ["google", "word_of_mouth", "partners"]
}

/** Par défaut : propositions + prospection actifs, le reste désactivé. */
export function defaultPermissions(): FlowPermissions {
  return {
    suggestions: true,
    followups: false,
    prospecting: true,
    reviews: false,
    prospect_emails: false,
    social: false,
  }
}

export function defaultProfile(): FlowProfile {
  return {
    stage: "starting",
    blockers: ["find_clients"],
    channels: defaultChannels("starting"),
    permissions: defaultPermissions(),
    actions: {},
    helpEnabled: true,
    answeredAt: null,
  }
}

/* ------------------------------ Validation ------------------------------- */

export type FlowAnswersInput = {
  stage: unknown
  blockers: unknown
  channels: unknown
  permissions: unknown
}

export type FlowAnswers = Pick<FlowProfile, "stage" | "blockers" | "channels" | "permissions">

/** Sans doublon, dans l'ordre de la liste officielle. */
function pickList<T extends string>(raw: unknown, list: readonly T[], guard: (v: unknown) => v is T): T[] | null {
  if (!Array.isArray(raw)) return null
  if (raw.length > list.length * 2) return null
  for (const v of raw) if (!guard(v)) return null
  return list.filter((k) => raw.includes(k))
}

/**
 * Valide les réponses envoyées par le navigateur. Refuse toute valeur inconnue.
 * Les domaines « toujours actif » sont forcés à vrai, les domaines « bientôt » à faux.
 */
export function parseFlowAnswers(input: FlowAnswersInput): { ok: true; value: FlowAnswers } | { ok: false; error: string } {
  if (!isFlowStage(input.stage)) return { ok: false, error: "Réponse inconnue." }
  const blockers = pickList(input.blockers, FLOW_BLOCKERS, isFlowBlocker)
  const channels = pickList(input.channels, FLOW_CHANNELS, isFlowChannel)
  if (!blockers || !channels) return { ok: false, error: "Réponse inconnue." }

  const raw = input.permissions
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Autorisation inconnue." }
  const entries = Object.entries(raw as Record<string, unknown>)
  const permissions = { ...defaultPermissions() }
  for (const k of FLOW_PERMISSIONS) permissions[k] = false
  for (const [k, v] of entries) {
    if (!isFlowPermission(k) || typeof v !== "boolean") return { ok: false, error: "Autorisation inconnue." }
    if (FLOW_SOON.includes(k) && v) return { ok: false, error: "Cette autorisation arrive bientôt." }
    permissions[k] = v
  }
  for (const k of FLOW_ALWAYS_ON) permissions[k] = true
  return { ok: true, value: { stage: input.stage, blockers, channels, permissions } }
}

/** Relit une ligne stockée (valeurs inconnues ignorées, jamais d'erreur). */
export function normalizeStoredProfile(row: {
  stage?: unknown
  blockers?: unknown
  channels?: unknown
  permissions?: unknown
  actions?: unknown
  helpEnabled?: unknown
  answeredAt?: unknown
}): FlowProfile {
  const base = defaultProfile()
  const stage = isFlowStage(row.stage) ? row.stage : base.stage
  const list = <T extends string>(raw: unknown, all: readonly T[], guard: (v: unknown) => v is T) =>
    Array.isArray(raw) ? all.filter((k) => raw.some((v) => guard(v) && v === k)) : null
  const permissions = { ...base.permissions }
  if (row.permissions && typeof row.permissions === "object") {
    for (const [k, v] of Object.entries(row.permissions as Record<string, unknown>)) {
      if (isFlowPermission(k) && typeof v === "boolean") permissions[k] = v
    }
  }
  for (const k of FLOW_ALWAYS_ON) permissions[k] = true
  for (const k of FLOW_SOON) permissions[k] = false

  const actions: FlowActionMemory = {}
  if (row.actions && typeof row.actions === "object" && !Array.isArray(row.actions)) {
    for (const [k, v] of Object.entries(row.actions as Record<string, unknown>)) {
      const entry = v as { state?: unknown; at?: unknown } | null
      if (entry && isFlowActionState(entry.state) && typeof entry.at === "string" && !Number.isNaN(Date.parse(entry.at))) {
        actions[k] = { state: entry.state, at: entry.at }
      }
    }
  }

  const answeredAt =
    row.answeredAt instanceof Date
      ? row.answeredAt.toISOString()
      : typeof row.answeredAt === "string" && row.answeredAt
        ? row.answeredAt
        : null

  return {
    stage,
    blockers: list(row.blockers, FLOW_BLOCKERS, isFlowBlocker) ?? base.blockers,
    channels: list(row.channels, FLOW_CHANNELS, isFlowChannel) ?? defaultChannels(stage),
    permissions,
    actions,
    helpEnabled: row.helpEnabled !== false,
    answeredAt,
  }
}

/** Mémorise la réponse à une action (faite / plus tard / pas pour moi). */
export function rememberAction(
  actions: FlowActionMemory,
  key: string,
  state: FlowActionState,
  now: Date,
): FlowActionMemory {
  return { ...actions, [key]: { state, at: now.toISOString() } }
}

/** Vrai si l'action est encore « en pause » à `now`. */
export function isActionSnoozed(actions: FlowActionMemory, key: string, now: Date): boolean {
  const m = actions[key]
  if (!m) return false
  const until = Date.parse(m.at) + FLOW_ACTION_COOLDOWN_DAYS[m.state] * 86_400_000
  return now.getTime() < until
}
