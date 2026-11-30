/**
 * L129 — Mémoire de Flow (fichier PUR : aucune base, aucun réseau, aucun mot métier).
 *
 * Une ligne `flow_memory` par entreprise : réglages du point du jour, consignes
 * données en texte libre, réponses aux propositions (« Pas maintenant » espacé,
 * « Jamais » définitif mais retirable), questions déjà posées, résultats, notes
 * corrigées par le pro et « cerveau » Markdown relu avant chaque proposition.
 */

export const LATER_STEPS_DAYS = [7, 14, 28] as const
export const DEFAULT_BRIEF_TIME = "08:00"
export const CALIBRATION_DAYS = 7
export const MAX_RULES = 30
export const RULE_MAX_LENGTH = 200
export const NOTES_MAX_LENGTH = 2000
export const MAX_OUTCOMES = 20
export const OUTCOME_MAX_AGE_DAYS = 56
export const SUMMARY_EVERY_DAYS = 7

export type TopicAnswer = "yes" | "later" | "never"
export const TOPIC_ANSWERS: readonly TopicAnswer[] = ["yes", "later", "never"]
export const isTopicAnswer = (v: unknown): v is TopicAnswer => typeof v === "string" && (TOPIC_ANSWERS as readonly string[]).includes(v)

export type TopicState = {
  state: "accepted" | "later" | "never"
  at: string
  /** « Pas maintenant » : nombre de reports (7, puis 14, puis 28 jours). */
  laterCount: number
  /** Fin de la pause (ISO) pour « Pas maintenant ». */
  until: string | null
}

/** Consigne du pro. Les `no_*` sont appliquées par les règles ; `note` est relue telle quelle. */
export type FlowRule = {
  id: string
  text: string
  kind: "no_sms" | "no_sms_weekend" | "no_sms_day" | "no_topic" | "note"
  /** 0 = dimanche … 6 = samedi (no_sms_day). */
  day?: number
  /** Sujet refusé (no_topic). */
  topic?: string
  at: string
}

export type FlowOutcome = { key: string; at: string; text: string }

export type FlowMemory = {
  enabled: boolean
  activatedAt: string | null
  briefTime: string
  smsEnabled: boolean
  rules: FlowRule[]
  topics: Record<string, TopicState>
  /** Identifiants des questions fréquentes déjà posées (jamais deux fois). */
  asked: string[]
  outcomes: FlowOutcome[]
  notes: string
  summarizedAt: string | null
}

export function defaultMemory(): FlowMemory {
  return {
    enabled: false,
    activatedAt: null,
    briefTime: DEFAULT_BRIEF_TIME,
    smsEnabled: true,
    rules: [],
    topics: {},
    asked: [],
    outcomes: [],
    notes: "",
    summarizedAt: null,
  }
}

/* ------------------------------- Lecture -------------------------------- */

const iso = (v: unknown): string | null => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString()
  if (typeof v === "string" && v && !Number.isNaN(Date.parse(v))) return v
  return null
}

export function parseBriefTime(v: unknown): string | null {
  const m = typeof v === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim()) : null
  return m ? `${m[1]}:${m[2]}` : null
}

export function briefMinutes(time: string): number {
  const t = parseBriefTime(time) ?? DEFAULT_BRIEF_TIME
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
}

/** Relit une ligne stockée : toute valeur inconnue est ignorée, jamais d'erreur. */
export function normalizeMemory(row: Partial<Record<keyof FlowMemory, unknown>> | null | undefined): FlowMemory {
  const base = defaultMemory()
  if (!row) return base
  const rules: FlowRule[] = []
  if (Array.isArray(row.rules)) {
    for (const r of row.rules as Array<Partial<FlowRule> | null>) {
      if (!r || typeof r.id !== "string" || typeof r.text !== "string") continue
      const kind = r.kind === "no_sms" || r.kind === "no_sms_weekend" || r.kind === "no_sms_day" || r.kind === "no_topic" ? r.kind : "note"
      const day = Number.isInteger(r.day) && (r.day as number) >= 0 && (r.day as number) <= 6 ? (r.day as number) : undefined
      if (kind === "no_sms_day" && day === undefined) continue
      if (kind === "no_topic" && typeof r.topic !== "string") continue
      rules.push({ id: r.id, text: r.text.slice(0, RULE_MAX_LENGTH), kind, day, topic: kind === "no_topic" ? r.topic : undefined, at: iso(r.at) ?? new Date(0).toISOString() })
    }
  }
  const topics: Record<string, TopicState> = {}
  if (row.topics && typeof row.topics === "object" && !Array.isArray(row.topics)) {
    for (const [k, v] of Object.entries(row.topics as Record<string, Partial<TopicState> | null>)) {
      if (!v || (v.state !== "accepted" && v.state !== "later" && v.state !== "never")) continue
      const at = iso(v.at)
      if (!at) continue
      topics[k] = { state: v.state, at, laterCount: Number.isInteger(v.laterCount) ? Math.max(0, v.laterCount as number) : 0, until: iso(v.until) }
    }
  }
  const outcomes: FlowOutcome[] = Array.isArray(row.outcomes)
    ? (row.outcomes as Array<Partial<FlowOutcome> | null>)
        .filter((o): o is FlowOutcome => !!o && typeof o.key === "string" && typeof o.text === "string" && !!iso(o.at))
        .map((o) => ({ key: o.key, at: iso(o.at) as string, text: o.text.slice(0, RULE_MAX_LENGTH) }))
    : []
  return {
    enabled: row.enabled === true,
    activatedAt: iso(row.activatedAt),
    briefTime: parseBriefTime(row.briefTime) ?? base.briefTime,
    smsEnabled: row.smsEnabled !== false,
    rules: rules.slice(0, MAX_RULES),
    topics,
    asked: Array.isArray(row.asked) ? [...new Set((row.asked as unknown[]).filter((x): x is string => typeof x === "string"))] : [],
    outcomes,
    notes: typeof row.notes === "string" ? row.notes.slice(0, NOTES_MAX_LENGTH) : "",
    summarizedAt: iso(row.summarizedAt),
  }
}

/* ---------------------------- Réponses aux sujets ---------------------------- */

const DAY_MS = 86_400_000

/** Réponse à une proposition : « Pas maintenant » = 7, puis 14, puis 28 jours ; « Jamais » = définitif. */
export function answerTopic(m: FlowMemory, key: string, answer: TopicAnswer, now: Date): FlowMemory {
  const prev = m.topics[key]
  let next: TopicState
  if (answer === "never") next = { state: "never", at: now.toISOString(), laterCount: prev?.laterCount ?? 0, until: null }
  else if (answer === "later") {
    const count = (prev?.laterCount ?? 0) + 1
    const days = LATER_STEPS_DAYS[Math.min(count, LATER_STEPS_DAYS.length) - 1]
    next = { state: "later", at: now.toISOString(), laterCount: count, until: new Date(now.getTime() + days * DAY_MS).toISOString() }
  } else next = { state: "accepted", at: now.toISOString(), laterCount: prev?.laterCount ?? 0, until: null }
  return { ...m, topics: { ...m.topics, [key]: next } }
}

/** Retire un « Jamais » (réautoriser le sujet). */
export function restoreTopic(m: FlowMemory, key: string): FlowMemory {
  if (!m.topics[key]) return m
  const topics = { ...m.topics }
  delete topics[key]
  const rules = m.rules.filter((r) => !(r.kind === "no_topic" && r.topic === key))
  return { ...m, topics, rules }
}

/** Sujet écarté maintenant : « Jamais », consigne « pas de … », ou « Pas maintenant » encore en pause. */
export function isTopicBlocked(m: FlowMemory, key: string, now: Date): boolean {
  const t = m.topics[key]
  if (t?.state === "never") return true
  if (m.rules.some((r) => r.kind === "no_topic" && r.topic === key)) return true
  if (t?.state === "later" && t.until && Date.parse(t.until) > now.getTime()) return true
  return false
}

/* --------------------------------- Consignes -------------------------------- */

const DAYS: Array<[RegExp, number]> = [
  [/\bdimanches?\b/, 0],
  [/\blundis?\b/, 1],
  [/\bmardis?\b/, 2],
  [/\bmercredis?\b/, 3],
  [/\bjeudis?\b/, 4],
  [/\bvendredis?\b/, 5],
  [/\bsamedis?\b/, 6],
]
export const DAY_LABELS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")

/** Retire e-mails et numéros de téléphone d'un texte (jamais envoyés ni stockés dans le cerveau). */
export function sanitizeText(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[retiré]")
    .replace(/(?:\+|00)?\d[\d\s.\-()]{7,}\d/g, "[retiré]")
    .replace(/\s+/g, " ")
    .trim()
}

/** Mots qui désignent un sujet (fournis par le pack : `{ topic: ["mot", …] }`). */
export type TopicWords = Record<string, string[]>

export type ParsedRule = Omit<FlowRule, "id" | "at">

/**
 * Refus EXPLICITE seulement (texte déjà « plié »). « Plus » seul est ambigu
 * (« je veux plus d'avis ») : dans le doute, la phrase reste une note.
 */
function isRefusal(f: string): boolean {
  if (f.trim().endsWith("?") || /\b(pas|plus) (assez|encore|rater|manquer|perdre|oublier)\b/.test(f)) return false
  return (
    /^\s*(pas|plus jamais|jamais|aucun|aucune|stop|sans|arrete[zr]?)\b/.test(f) ||
    /\bpas de (sms|messages?|textos?)\b/.test(f) ||
    /\b(ne|n) (veux|veut|voulons|souhaite|desire) (pas|plus|jamais)\b/.test(f) ||
    /\b(veux|souhaite) (pas|plus jamais)\b/.test(f) ||
    /\b(ne|n) (me |m )?(propose[sz]?|envoie[sz]?|envoyez|parle[sz]?|contacte[sz]?|fais|faites)( (moi|nous))? (pas|plus|jamais)\b/.test(f)
  )
}

/** Mot entier, pluriel admis : « pub » ne capte pas « publication ». */
const wordRe = (w: string) => new RegExp(`\\b${fold(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[sx]?\\b`)

/**
 * Reconnaît une consigne simple par règles : « pas de SMS » (toujours, le
 * week-end ou un jour donné) ; « pas de <sujet> » → sujet écarté.
 * Toute autre phrase est gardée telle quelle comme note.
 */
export function parseRule(raw: string, words: TopicWords): ParsedRule | null {
  const text = sanitizeText(raw).slice(0, RULE_MAX_LENGTH)
  if (text.length < 3) return null
  const f = fold(text)
  if (!isRefusal(f)) return { text, kind: "note" }
  if (/\b(sms|messages?|textos?|prevenir|previens)\b/.test(f)) {
    if (/\bweek[- ]?ends?\b/.test(f)) return { text, kind: "no_sms_weekend" }
    for (const [re, day] of DAYS) if (re.test(f)) return { text, kind: "no_sms_day", day }
    // Arrêt total seulement s'il s'agit bien des SMS, sans moment précisé qu'on ne sait pas lire.
    if (/\b(sms|textos?)\b/.test(f) && !/\b(matin|midi|soir|nuit|avant|apres|pendant|quand|vacances)\b/.test(f)) return { text, kind: "no_sms" }
    return { text, kind: "note" }
  }
  for (const [topic, list] of Object.entries(words)) {
    if (list.some((w) => wordRe(w).test(f))) return { text, kind: "no_topic", topic }
  }
  return { text, kind: "note" }
}

/** Ajoute une consigne (sans doublon, au plus MAX_RULES : la plus ancienne note sort d'abord). */
export function addRule(m: FlowMemory, rule: ParsedRule, now: Date, id: string): FlowMemory {
  const same = m.rules.find((r) => fold(r.text) === fold(rule.text) || (rule.kind === "no_sms_day" && r.kind === "no_sms_day" && r.day === rule.day) || (rule.kind === "no_topic" && r.kind === "no_topic" && r.topic === rule.topic))
  if (same) return m
  let rules = [...m.rules, { ...rule, id, at: now.toISOString() }]
  while (rules.length > MAX_RULES) {
    const i = rules.findIndex((r) => r.kind === "note")
    rules = rules.filter((_, j) => j !== (i >= 0 ? i : 0))
  }
  return { ...m, rules }
}

export function removeRule(m: FlowMemory, id: string): FlowMemory {
  return { ...m, rules: m.rules.filter((r) => r.id !== id) }
}

/** SMS autorisé ce jour de semaine (0 = dimanche) ? */
export function smsAllowedOn(m: FlowMemory, weekday: number): boolean {
  const weekend = weekday === 0 || weekday === 6
  return !m.rules.some((r) => r.kind === "no_sms" || (r.kind === "no_sms_weekend" && weekend) || (r.kind === "no_sms_day" && r.day === weekday))
}

export function addOutcome(m: FlowMemory, o: FlowOutcome): FlowMemory {
  return { ...m, outcomes: [o, ...m.outcomes].slice(0, MAX_OUTCOMES) }
}

export function markAsked(m: FlowMemory, id: string): FlowMemory {
  return m.asked.includes(id) ? m : { ...m, asked: [...m.asked, id] }
}

/** Jour de la semaine de calibrage (1 à 7), sinon null. */
export function calibrationDay(m: FlowMemory, today: string): number | null {
  if (!m.enabled || !m.activatedAt) return null
  const start = Date.parse(`${m.activatedAt.slice(0, 10)}T12:00:00Z`)
  const day = Math.floor((Date.parse(`${today}T12:00:00Z`) - start) / DAY_MS) + 1
  return day >= 1 && day <= CALIBRATION_DAYS ? day : null
}

/* ------------------------- Résumé hebdomadaire (règles) ------------------------- */

/**
 * Résumé une fois par semaine, SANS IA : consignes toujours gardées, pauses
 * terminées retirées, résultats de plus de 8 semaines oubliés, notes bornées.
 */
export function summarizeMemory(m: FlowMemory, now: Date): FlowMemory {
  if (m.summarizedAt && now.getTime() - Date.parse(m.summarizedAt) < SUMMARY_EVERY_DAYS * DAY_MS) return m
  const topics: Record<string, TopicState> = {}
  for (const [k, t] of Object.entries(m.topics)) {
    if (t.state === "later" && t.until && Date.parse(t.until) <= now.getTime()) {
      // Pause finie : on garde seulement le compteur pour espacer la prochaine.
      topics[k] = { ...t, until: null }
      continue
    }
    if (t.state === "accepted" && now.getTime() - Date.parse(t.at) > OUTCOME_MAX_AGE_DAYS * DAY_MS) continue
    topics[k] = t
  }
  const outcomes = m.outcomes.filter((o) => now.getTime() - Date.parse(o.at) <= OUTCOME_MAX_AGE_DAYS * DAY_MS).slice(0, MAX_OUTCOMES)
  return { ...m, topics, outcomes, notes: m.notes.slice(0, NOTES_MAX_LENGTH), summarizedAt: now.toISOString() }
}

/* ------------------------------ Cerveau Markdown ------------------------------ */

export type BrainLabels = {
  profile: string
  rules: string
  never: string
  worked: string
  notes: string
  /** Libellé lisible d'un sujet (clé neutre → texte du pack). */
  topic: (key: string) => string
}

/** Texte Markdown relu avant chaque proposition (aucun e-mail ni téléphone, aucun nom de client). */
export function renderBrain(m: FlowMemory, profileLine: string, labels: BrainLabels): string {
  const lines: string[] = []
  lines.push(`## ${labels.profile}`, sanitizeText(profileLine) || "-")
  lines.push("", `## ${labels.rules}`)
  lines.push(...(m.rules.length ? m.rules.map((r) => `- ${sanitizeText(r.text)}`) : ["-"]))
  const never = Object.entries(m.topics).filter(([, t]) => t.state === "never")
  lines.push("", `## ${labels.never}`)
  lines.push(...(never.length ? never.map(([k]) => `- ${labels.topic(k)}`) : ["-"]))
  lines.push("", `## ${labels.worked}`)
  lines.push(...(m.outcomes.length ? m.outcomes.slice(0, 10).map((o) => `- ${sanitizeText(o.text)}`) : ["-"]))
  if (m.notes.trim()) lines.push("", `## ${labels.notes}`, sanitizeText(m.notes))
  return lines.join("\n")
}
