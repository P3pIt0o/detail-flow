/**
 * L175 — Centre de formation DetailFlow : types partagés (fichier PUR, sans I/O).
 * Les contenus vivent dans `content/formation/*.json` ; les lots suivants en ajoutent sans toucher au code.
 */

export const PATH_IDS = ["demarrer", "lancer", "developper", "structurer"] as const
export type PathId = (typeof PATH_IDS)[number]

export type CalculatorId = "taux-horaire" | "ceramique" | "deplacement"

export type StepTool =
  | { kind: "calculateur"; id: CalculatorId }
  | { kind: "checklist"; id: string }
  | { kind: "texte"; text: string }

export type StepCheck = { key: string; label: string }

export type StepSource = { label: string; url: string }

/** Format L176 : une étape = un problème réel, une méthode, un outil, une preuve. */
export type Step = {
  key: string
  path: PathId
  title: string
  minutes: number
  /** Parcours « Lancer » : repère dans les 90 premiers jours (J1 à J90). */
  jour?: number
  /** Résumé public (titre + intro) : seul contenu visible sans connexion. */
  intro: string
  sauras: string
  probleme: string
  methode: string[]
  outil: StepTool
  preuve: string
  checks: StepCheck[]
  /** Seulement pour une fonction DetailFlow qui existe réellement. */
  daf?: { text: string; label: string; href: string }
  sources?: StepSource[]
}

export type PathMeta = {
  id: PathId
  number: number
  title: string
  subtitle: string
  /** Parcours dont le contenu est livré plus tard : étapes nommées seulement. */
  upcoming?: string[]
}

export type ToolEntry = {
  id: string
  title: string
  kind: "calculateur" | "checklist" | "modele"
  summary: string
  ready: boolean
}

export type Checklist = { id: string; title: string; intro: string; items: Array<{ key: string; label: string }> }

/** Clés de réponses acceptées (liste blanche). Toute autre clé est refusée côté serveur. */
export const ANSWER_KEYS = [
  "statut",
  "assurance",
  "materiel",
  "taux-horaire",
  "formules",
  "deplacement",
  "ceramique",
  "page-reservation",
  "premier-client",
  "objectifs",
  "demarchage",
  "campagne",
] as const
export type AnswerKey = (typeof ANSWER_KEYS)[number]

export function isAnswerKey(v: unknown): v is AnswerKey {
  return typeof v === "string" && (ANSWER_KEYS as readonly string[]).includes(v)
}

export type Formula = { nom: string; contenu: string; prixCents: number; dureeMin: number }
export type HourlyAnswer = { chargesCents: number; revenuCents: number; tauxBp: number; heures: number; resultCents: number }
export type TravelAnswer = { zoneKm: number; fraisCents: number }

export type CeramicAnswer = { productCents: number; minutes: number; hourlyRateCents: number; totalCents: number }

export type Outreach = "personne" | "email" | "telephone"
/** Campagne e-mail : noms d'entreprises (jamais d'adresse) et réponses reçues par objet. */
export type Campaign = { entreprises: string[]; reponses: number[] }

export type AnswerValueMap = {
  demarchage: Outreach
  campagne: Campaign
  ceramique: CeramicAnswer
  statut: "micro" | "societe" | "autre" | "pas-encore"
  assurance: "oui" | "en-cours" | "non"
  materiel: string
  "taux-horaire": HourlyAnswer
  formules: Formula[]
  deplacement: TravelAnswer
  "page-reservation": "oui" | "non"
  "premier-client": "oui" | "non"
  objectifs: string
}
export type Answers = Partial<AnswerValueMap>
