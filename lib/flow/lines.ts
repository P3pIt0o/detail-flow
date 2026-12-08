/**
 * L156 — « un réglage par ligne » (fichier PUR). Chaque état est CALCULÉ à partir des réglages que les
 * moteurs d'envoi lisent (L130, L91, L137, L152, avis, stock) : ce que l'écran affiche est ce qui s'exécute.
 */

export const LINE_KEYS = ["followups", "gaps", "reviews", "quote", "thanks", "weather", "instagram", "stock", "prospecting"] as const
export type LineKey = (typeof LINE_KEYS)[number]
export type LineState = "auto" | "ask" | "off"
export const PRESETS = ["discreet", "balanced", "autonomous"] as const
export type Preset = (typeof PRESETS)[number]

export const isLineKey = (v: unknown): v is LineKey => (LINE_KEYS as readonly unknown[]).includes(v)
export const isLineState = (v: unknown): v is LineState => v === "auto" || v === "ask" || v === "off"
export const isPreset = (v: unknown): v is Preset => (PRESETS as readonly unknown[]).includes(v)

export const LINE_LABELS: Record<LineKey, string> = {
  followups: "Rappels d'entretien et clients absents",
  gaps: "Offres jours creux",
  reviews: "Demandes d'avis",
  quote: "Relance des devis",
  thanks: "Remerciement",
  weather: "Pluie ou gel",
  instagram: "Publications Instagram",
  stock: "Stock de produits",
  prospecting: "Prospection par e-mail",
}

export const LINE_SENTENCES: Record<LineKey, string> = {
  followups: "Un message quand l'entretien approche, ou à un client qui n'est pas revenu depuis un moment.",
  gaps: "Quand un jour reste à moitié vide, la prestation habituelle du client à prix réduit.",
  reviews: "Une demande d'avis après la visite.",
  quote: "Un message si un devis envoyé reste sans réponse.",
  thanks: "Un message de remerciement après la visite.",
  weather: "Un autre créneau proposé quand la pluie ou le gel menacent un rendez-vous chez le client.",
  instagram: "Une publication par semaine avec vos photos.",
  stock: "Une alerte quand un produit va manquer. Rien n'est envoyé à vos clients.",
  prospecting: "Des e-mails aux professionnels près de chez vous.",
}

export const STATE_LABELS: Record<LineState, string> = { auto: "Tout seul", ask: "Me demande", off: "Arrêté" }

export const PRESET_TEXTS: Record<Preset, { title: string; sentence: string; advised?: boolean }> = {
  discreet: { title: "Discret", sentence: "Il prépare tout, vous validez chaque envoi" },
  balanced: { title: "Équilibré", sentence: "Seul pour les rappels et Instagram, vous validez les offres et les avis", advised: true },
  autonomous: { title: "Autonome", sentence: "Il fait tout seul, vous recevez le compte rendu" },
}

/** « Équilibré » ne promet pas Instagram tant que la publication n'est pas ouverte. */
export const presetSentence = (preset: Preset, instagramSoon: boolean): string =>
  preset === "balanced" && instagramSoon ? PRESET_TEXTS.balanced.sentence.replace(" et Instagram", "") : PRESET_TEXTS[preset].sentence

export type LinesInput = {
  flow: { weatherEnabled: boolean; followupsEnabled: boolean; followupsAutoSend: boolean }
  /** Règles L91 activées. */
  rules: Partial<Record<"maintenance" | "quote" | "inactive" | "thanks", boolean>>
  automationsAllowed: boolean
  /** `flow_agent_settings.modes`. */
  stored: Record<string, unknown>
  review: {
    /** Réglage `review_request_enabled`. */
    setting: boolean
    /** « oui » devenu automatique au point après prestation. */
    autoAnswer: boolean
    /** Autorisation du questionnaire, point du jour actif. */
    dailyPermission: boolean
    /** Droit de la formule (`review_requests`). */
    allowed?: boolean
    /** Un lien d'avis est connu : sans lui, aucune demande n'est préparée ni envoyée. */
    link?: boolean
  }
  /** « oui » devenu automatique à la question du prochain rendez-vous : un e-mail part au client. */
  nextBookingAuto?: boolean
  stockOn: boolean
  prospectingAllowed: boolean
  prospectingSoon: boolean
  /** Publication Instagram pas encore configurée sur la plateforme. */
  instagramSoon?: boolean
}

/** Les deux messages de la ligne des relances : chacun peut partir seul, attendre ou être arrêté. */
export type FollowupHalves = { maintenance: LineState; inactive: LineState }

export type Line = {
  key: LineKey
  state: LineState
  choices: LineState[]
  locked: boolean
  soon: boolean
  note: string | null
  halves?: FollowupHalves
}

const ALL: LineState[] = ["auto", "ask", "off"]

const stored = (s: Record<string, unknown>, key: string): LineState | null => (isLineState(s[key]) ? (s[key] as LineState) : null)

const blocks = (chosen: unknown) => chosen === "ask" || chosen === "off"

function followupHalves(i: LinesInput): FollowupHalves {
  const half = (rule: boolean | undefined, alone: boolean): LineState => {
    if ((i.automationsAllowed && rule) || (i.flow.followupsEnabled && alone)) return "auto"
    return i.flow.followupsEnabled ? "ask" : "off"
  }
  return {
    maintenance: half(i.rules.maintenance, i.flow.followupsAutoSend),
    inactive: half(i.rules.inactive, i.flow.followupsAutoSend && i.stored.absents === "auto"),
  }
}

function followupsLine(i: LinesInput): Pick<Line, "state" | "note" | "halves"> {
  const halves = followupHalves(i)
  const nextBooking = i.nextBookingAuto === true && !blocks(i.stored.followups)
  if (halves.maintenance !== "auto" && halves.inactive !== "auto" && !nextBooking) {
    return { state: i.flow.followupsEnabled ? "ask" : "off", note: null, halves }
  }
  const notes: string[] = []
  if (halves.maintenance !== "auto") {
    notes.push(halves.maintenance === "ask" ? "Les rappels d'entretien restent à valider." : "Les rappels d'entretien sont arrêtés.")
  }
  if (halves.inactive !== "auto") {
    notes.push(
      halves.inactive === "ask"
        ? "Les clients absents restent à valider tant que vous n'avez pas choisi « Tout seul » ici."
        : "Les messages aux clients absents sont arrêtés.",
    )
  }
  if (nextBooking) notes.push("Après une prestation, le prochain rendez-vous est aussi proposé tout seul.")
  return { state: "auto", note: notes.join(" ") || null, halves }
}

/** Un choix « Me demande » / « Arrêté » bloque les chemins automatiques ; le réglage activé, lui, envoie toujours. */
function reviewsState(i: LinesInput): LineState {
  if (i.review.setting) return "auto"
  const chosen = stored(i.stored, "reviews")
  if (chosen === "ask" || chosen === "off") return chosen
  return i.review.autoAnswer || i.review.dailyPermission ? "auto" : "ask"
}

function ruleState(i: LinesInput, type: "quote" | "thanks"): LineState {
  if (!i.automationsAllowed) return "off"
  if (i.rules[type]) return "auto"
  return stored(i.stored, type) === "ask" ? "ask" : "off"
}

export function lineStates(i: LinesInput): Record<LineKey, Line> {
  const line = (key: LineKey, state: LineState, over: Partial<Line> = {}): Line => ({
    key,
    state,
    choices: ALL,
    locked: false,
    soon: false,
    note: null,
    ...over,
  })
  const followups = followupsLine(i)
  const locked = !i.automationsAllowed
  const noLink = i.review.link === false ? "Ajoutez votre lien d'avis dans « Paramètres » : sans lui, aucune demande n'est préparée ni envoyée." : null
  return {
    followups: line("followups", followups.state, followups),
    gaps: line("gaps", stored(i.stored, "gaps") ?? "ask"),
    reviews: i.review.allowed === false ? line("reviews", "off", { locked: true }) : line("reviews", reviewsState(i), { note: noLink }),
    quote: line("quote", ruleState(i, "quote"), { locked }),
    thanks: line("thanks", ruleState(i, "thanks"), { locked }),
    weather: line("weather", !i.flow.weatherEnabled ? "off" : stored(i.stored, "weather") === "auto" ? "auto" : "ask"),
    instagram: line("instagram", stored(i.stored, "instagram") ?? "ask", { soon: i.instagramSoon === true }),
    stock: line("stock", i.stockOn ? "auto" : "off", { choices: ["auto", "off"] }),
    prospecting: line("prospecting", stored(i.stored, "prospecting") ?? (i.prospectingAllowed ? "ask" : "off"), { soon: i.prospectingSoon }),
  }
}

/** Choix du mode pour une ligne ; null : le mode n'y touche pas. */
export function presetState(preset: Preset, key: LineKey): LineState | null {
  if (key === "stock") return null
  if (preset === "discreet") return "ask"
  if (preset === "autonomous") return "auto"
  return key === "followups" || key === "instagram" ? "auto" : "ask"
}

/** Lignes à régler quand on choisit un mode : toutes sauf les lignes personnalisées. */
export function presetPlan(preset: Preset, custom: readonly LineKey[]): Array<[LineKey, LineState]> {
  return LINE_KEYS.flatMap((key) => {
    const state = custom.includes(key) ? null : presetState(preset, key)
    return state ? [[key, state] as [LineKey, LineState]] : []
  })
}

export const customLines = (raw: unknown): LineKey[] => (Array.isArray(raw) ? raw.filter(isLineKey) : [])

/** Une ligne différente du mode est personnalisée ; revenue à la valeur du mode, elle le suit de nouveau. */
export function nextCustom(custom: readonly LineKey[], preset: Preset | null, key: LineKey, state: LineState): LineKey[] {
  const others = custom.filter((k) => k !== key)
  if (key === "stock") return others
  return preset && presetState(preset, key) === state ? others : [...others, key]
}

/* ------------------------------ Point après prestation ------------------------------ */

/**
 * « Me demande » : le « oui » automatique redevient une question (demande d'avis selon la ligne des avis,
 * prochain rendez-vous selon la ligne des rappels). Avis « Arrêté » : la question n'est plus posée.
 * Vaut pour ce passage seulement : les réglages enregistrés ne changent pas.
 */
export function gatedCallSettings<T extends { retired: string[]; autoAnswers: Partial<Record<string, "yes" | "no">> }>(
  settings: T,
  chosenReviews: unknown,
  chosenFollowups?: unknown,
): T {
  if (!blocks(chosenReviews) && !blocks(chosenFollowups)) return settings
  const autoAnswers = { ...settings.autoAnswers }
  if (blocks(chosenReviews)) delete autoAnswers.review
  if (blocks(chosenFollowups) && autoAnswers.next_booking === "yes") delete autoAnswers.next_booking
  const retired = chosenReviews === "off" && !settings.retired.includes("review") ? [...settings.retired, "review"] : settings.retired
  return { ...settings, autoAnswers, retired }
}

/* ----------------------------------- Mise en route ---------------------------------- */

export type SetupAnswers = { pros: "yes" | "no"; clients: "auto" | "ask" | "no"; instagram: "auto" | "ask" | "no" }

export function parseSetupAnswers(raw: unknown): SetupAnswers | null {
  const a = (raw ?? {}) as Record<string, unknown>
  const three = (v: unknown) => v === "auto" || v === "ask" || v === "no"
  if ((a.pros !== "yes" && a.pros !== "no") || !three(a.clients) || !three(a.instagram)) return null
  return { pros: a.pros, clients: a.clients, instagram: a.instagram } as SetupAnswers
}

/** Lignes qui envoient seules aujourd'hui et que ces réponses arrêteraient : annoncées avant d'appliquer. */
export function stoppedBySetup(autoNow: readonly LineKey[], a: SetupAnswers): LineKey[] {
  const next = new Map(setupPlan(a).lines)
  return autoNow.filter((k) => next.has(k) && next.get(k) !== "auto")
}

/** Mode retenu et lignes à régler d'après les 3 réponses. */
export function setupPlan(a: SetupAnswers): { preset: Preset | null; lines: Array<[LineKey, LineState]> } {
  const preset: Preset | null = a.clients === "auto" ? "autonomous" : a.clients === "ask" ? "discreet" : null
  const own: Array<[LineKey, LineState]> = [
    ["prospecting", a.pros === "yes" ? "ask" : "off"],
    ["instagram", a.instagram === "no" ? "off" : a.instagram],
  ]
  const base: Array<[LineKey, LineState]> = preset
    ? presetPlan(preset, ["prospecting", "instagram"])
    : (["followups", "gaps", "reviews", "quote", "thanks", "weather"] as LineKey[]).map((k) => [k, "off"])
  return { preset, lines: [...base, ...own] }
}
