/**
 * L175 — Progression et réponses (fichier PUR). Tout ce qui vient du navigateur est validé ici (liste blanche).
 */
import { parseTicketSignup } from "@/lib/newsletter/signup"
import { STEPS, PATHS, stepsOfPath, getStep, isKnownCheck } from "./content"
import { clampContributionBp, MAX_SERVICE_PRICE_CENTS } from "./calculators"
import { isAnswerKey, type AnswerKey, type Answers, type Formula, type PathId, type Step } from "./types"

const MAX_TEXT = 400
const MAX_CENTS = 10_000_000_000

function cleanText(v: unknown, max = MAX_TEXT): string | null {
  if (typeof v !== "string") return null
  const t = v.replace(/\s+/g, " ").trim()
  return t.length <= max ? t : null
}

/** Saisie sur plusieurs lignes (listes) : les retours à la ligne sont gardés, le reste des espaces est réduit. */
function cleanLines(v: unknown, max = MAX_TEXT): string | null {
  if (typeof v !== "string") return null
  const t = v.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
  return t.length <= max ? t : null
}

function cents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_CENTS ? v : null
}

/** Valide une réponse reçue du navigateur : clé de la liste blanche, valeur du bon type. Sinon null (refusée). */
export function parseAnswer(key: unknown, value: unknown): { key: AnswerKey; value: unknown } | null {
  if (!isAnswerKey(key)) return null
  switch (key) {
    case "statut":
      return value === "micro" || value === "societe" || value === "autre" || value === "pas-encore" ? { key, value } : null
    case "assurance":
      return value === "oui" || value === "en-cours" || value === "non" ? { key, value } : null
    case "page-reservation":
    case "premier-client":
      return value === "oui" || value === "non" ? { key, value } : null
    case "materiel":
    case "objectifs": {
      const t = cleanLines(value)
      return t === null ? null : { key, value: t }
    }
    case "taux-horaire": {
      const v = value as Record<string, unknown> | null
      if (!v || typeof v !== "object") return null
      const charges = cents(v.chargesCents)
      const revenu = cents(v.revenuCents)
      const result = cents(v.resultCents)
      const heures = typeof v.heures === "number" && Number.isFinite(v.heures) && v.heures > 0 && v.heures <= 744 ? v.heures : null
      const taux = typeof v.tauxBp === "number" && Number.isFinite(v.tauxBp) ? clampContributionBp(v.tauxBp) : null
      if (charges === null || revenu === null || result === null || heures === null || taux === null) return null
      return { key, value: { chargesCents: charges, revenuCents: revenu, tauxBp: taux, heures, resultCents: result } }
    }
    case "deplacement": {
      const v = value as Record<string, unknown> | null
      if (!v || typeof v !== "object") return null
      const frais = cents(v.fraisCents)
      const zone = typeof v.zoneKm === "number" && Number.isFinite(v.zoneKm) && v.zoneKm >= 0 && v.zoneKm <= 5000 ? v.zoneKm : null
      return frais === null || zone === null ? null : { key, value: { zoneKm: zone, fraisCents: frais } }
    }
    case "ceramique": {
      const v = value as Record<string, unknown> | null
      if (!v || typeof v !== "object") return null
      const product = cents(v.productCents)
      const rate = cents(v.hourlyRateCents)
      const total = cents(v.totalCents)
      const minutes = typeof v.minutes === "number" && Number.isFinite(v.minutes) && v.minutes >= 0 && v.minutes <= 100_000 ? v.minutes : null
      return product === null || rate === null || total === null || minutes === null
        ? null
        : { key, value: { productCents: product, minutes, hourlyRateCents: rate, totalCents: total } }
    }
    case "formules": {
      if (!Array.isArray(value) || value.length === 0 || value.length > 3) return null
      const out: Formula[] = []
      for (const raw of value) {
        const f = raw as Record<string, unknown> | null
        if (!f || typeof f !== "object") return null
        const nom = cleanText(f.nom, 60)
        const contenu = cleanLines(f.contenu, 300)
        const prix = cents(f.prixCents)
        const duree = typeof f.dureeMin === "number" && Number.isInteger(f.dureeMin) && f.dureeMin > 0 && f.dureeMin <= 1440 ? f.dureeMin : null
        // Le prix finit dans `services.basePriceCents` (entier SQL).
        if (!nom || contenu === null || prix === null || prix > MAX_SERVICE_PRICE_CENTS || duree === null) return null
        out.push({ nom, contenu, prixCents: prix, dureeMin: duree })
      }
      return { key, value: out }
    }
  }
}

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export type FormationSignup =
  | { ok: true; robot: true }
  | { ok: true; robot: false; email: string; firstName: string; ticket: ReturnType<typeof parseTicketSignup> }
  | { ok: false; error: "email" | "prenom" }

/**
 * Inscription gratuite : prénom + e-mail. La case « Ticket » est NON cochée par défaut ; l'inscription au Ticket
 * n'a lieu que si elle est cochée (même accord explicite que L174). Champ piège rempli = robot, rien n'est fait.
 */
export function parseFormationSignup(input: { email: unknown; firstName: unknown; ticket: unknown; country?: unknown; trap?: unknown }): FormationSignup {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
  if (str(input.trap)) return { ok: true, robot: true }
  const email = str(input.email).toLowerCase()
  if (!EMAIL_RX.test(email) || email.length > 254) return { ok: false, error: "email" }
  const firstName = str(input.firstName).slice(0, 40)
  if (!firstName) return { ok: false, error: "prenom" }
  const wantsTicket = str(input.ticket) === "oui"
  const ticket = parseTicketSignup({ email, firstName, country: input.country, consent: wantsTicket ? "oui" : "" })
  return { ok: true, robot: false, email, firstName, ticket }
}

/** Case cochable : l'étape et la case doivent exister dans le contenu. */
export function parseCheck(stepKey: unknown, itemKey: unknown): { stepKey: string; itemKey: string } | null {
  if (typeof stepKey !== "string" || typeof itemKey !== "string") return null
  return isKnownCheck(stepKey, itemKey) ? { stepKey, itemKey } : null
}

export function parseStepKey(stepKey: unknown): Step | null {
  return typeof stepKey === "string" ? getStep(stepKey) : null
}

/** Étapes d'un parcours faites / total. */
export function pathProgress(pathId: PathId, doneKeys: ReadonlySet<string>): { done: number; total: number } {
  const steps = stepsOfPath(pathId)
  return { done: steps.filter((s) => doneKeys.has(s.key)).length, total: steps.length }
}

/** Déblocage séquentiel : un parcours s'ouvre quand le précédent est terminé ; le 1er est toujours ouvert ; un parcours sans contenu reste fermé. */
export function isPathUnlocked(pathId: PathId, doneKeys: ReadonlySet<string>): boolean {
  const idx = PATHS.findIndex((p) => p.id === pathId)
  if (idx < 0) return false
  if (stepsOfPath(pathId).length === 0) return false
  if (idx === 0) return true
  const prev = PATHS[idx - 1]
  const p = pathProgress(prev.id, doneKeys)
  return p.total > 0 && p.done === p.total
}

/** « Ta prochaine étape » : première étape non faite d'un parcours ouvert. null = tout est fait. */
export function nextStep(doneKeys: ReadonlySet<string>): Step | null {
  for (const s of STEPS) {
    if (!doneKeys.has(s.key) && isPathUnlocked(s.path, doneKeys)) return s
  }
  return null
}

export function stepNumber(stepKey: string): { n: number; total: number } | null {
  const step = getStep(stepKey)
  if (!step) return null
  const list = stepsOfPath(step.path)
  return { n: list.findIndex((s) => s.key === stepKey) + 1, total: list.length }
}

/** Titre de l'accueil : « Encore N étapes et tu peux prendre ton premier client ». */
export function homeHeadline(doneKeys: ReadonlySet<string>): string {
  const left = stepsOfPath("demarrer").filter((s) => !doneKeys.has(s.key)).length
  if (left === 0) return "Tu as tout ce qu'il faut pour prendre ton premier client"
  return `Encore ${left} étape${left > 1 ? "s" : ""} et tu peux prendre ton premier client`
}

export type DossierLine = { id: string; label: string; stepKey: string; stepNumber: number; value: string | null; done: boolean }

/** Parcours entièrement terminés (badge « Parcours … terminé »). */
export function completedPaths(doneKeys: ReadonlySet<string>): string[] {
  return PATHS.filter((p) => {
    const prog = pathProgress(p.id, doneKeys)
    return prog.total > 0 && prog.done === prog.total
  }).map((p) => p.title)
}

const DOSSIER: Array<{ id: string; label: string; stepKey: string; answer: AnswerKey }> = [
  { id: "statut", label: "Statut", stepKey: "statut", answer: "statut" },
  { id: "assurance", label: "Assurance", stepKey: "obligations", answer: "assurance" },
  { id: "materiel", label: "Matériel", stepKey: "materiel", answer: "materiel" },
  { id: "taux", label: "Taux horaire", stepKey: "taux-horaire", answer: "taux-horaire" },
  { id: "formules", label: "Formules", stepKey: "formules", answer: "formules" },
  { id: "reservation", label: "Page de réservation", stepKey: "page-reservation", answer: "page-reservation" },
  { id: "client", label: "Premier client", stepKey: "premiers-clients", answer: "premier-client" },
]

/** Réponse négative : même si l'étape est passée, la ligne du dossier n'est pas cochée. */
const NEGATIVE = new Set<unknown>(["non", "pas-encore"])

const STATUT_LABEL = { micro: "Micro-entreprise", societe: "Société", autre: "Autre statut", "pas-encore": "Pas encore choisi" } as const

/** « Ton dossier d'entreprise » : cochée quand l'étape est faite (`done`), en pointillés sinon ; `value` = réponse lisible. */
export function buildDossier(answers: Answers, doneKeys: ReadonlySet<string> = new Set()): DossierLine[] {
  return DOSSIER.map((d, i) => {
    const raw = answers[d.answer]
    let value: string | null = null
    if (raw !== undefined) {
      if (d.answer === "statut") value = STATUT_LABEL[raw as keyof typeof STATUT_LABEL] ?? null
      else if (d.answer === "assurance") value = raw === "oui" ? "En place" : raw === "en-cours" ? "En cours" : "Pas encore"
      else if (d.answer === "materiel") value = typeof raw === "string" && raw ? "Liste écrite" : null
      else if (d.answer === "taux-horaire") value = "Calculé"
      else if (d.answer === "formules") value = `${(raw as Formula[]).length} formule${(raw as Formula[]).length > 1 ? "s" : ""}`
      else value = raw === "oui" ? "Oui" : "Pas encore"
    }
    return { id: d.id, label: d.label, stepKey: d.stepKey, stepNumber: i + 1, value, done: doneKeys.has(d.stepKey) && !NEGATIVE.has(raw) }
  })
}
