/**
 * L175 — Reprise des réponses de la formation par Flow : PROPOSITION d'abord, copie seulement après confirmation.
 * Règles : copie uniquement vers une entreprise dont l'utilisateur de la session est membre (relu en base) ;
 * les réponses sont relues en base par `userId`, jamais reçues du navigateur ; prestations créées MASQUÉES.
 */
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companyMembers, formationImports, services } from "@/lib/db/schema"
import { getAnswers, listDoneSteps } from "./store"
import { FIRST_CLIENT } from "./first-client"
import { nextStep, stepNumber } from "./progress"
import type { Answers, Formula } from "./types"

export type FlowFormationProposal = {
  services: Formula[]
  hourlyRateCents: number | null
  travelFeeCents: number | null
  /** « Tu en étais à l'étape 7 : … » */
  resume: { title: string; n: number; total: number } | null
  /** Façon de démarcher choisie : montrée pour mémoire, jamais écrite dans les réglages. */
  demarchage: string | null
  /** Une seule ligne discrète. */
  line: string
}

/** Fonction pure : ce que Flow peut proposer à partir des réponses (rien si rien n'a été répondu ni fait). */
export function buildFlowProposal(answers: Answers, doneKeys: ReadonlySet<string>): FlowFormationProposal | null {
  if (Object.keys(answers).length === 0 && doneKeys.size === 0) return null
  const formules = answers.formules ?? []
  const hourly = answers["taux-horaire"]?.resultCents ?? null
  const travel = answers.deplacement?.fraisCents ?? null
  const next = nextStep(doneKeys)
  const num = next ? stepNumber(next.key) : null
  const resume = next && num ? { title: next.title, n: num.n, total: num.total } : null
  const demarchage = FIRST_CLIENT.facons.find((f) => f.id === answers.demarchage)?.label ?? null
  if (formules.length === 0 && hourly === null && travel === null && !resume && !demarchage) return null
  // La ligne ne promet que ce que la confirmation copie vraiment : les formules. Taux et frais sont montrés pour mémoire.
  const line = formules.length
    ? `Flow · je peux reprendre ${formules.length > 1 ? `tes ${formules.length} formules` : "ta formule"} de la formation. Rien ne change sans ton accord.`
    : hourly !== null || travel !== null
      ? "Flow · retrouve tes repères de la formation."
      : !resume && demarchage
        ? "Flow · retrouve la façon de démarcher choisie dans la formation."
        : "Flow · tu peux reprendre ta formation là où tu t'es arrêté."
  return { services: formules, hourlyRateCents: hourly, travelFeeCents: travel, resume, demarchage, line }
}

/** L'utilisateur de la session est-il bien membre de CETTE entreprise ? (relu en base, même pour un super-admin.) */
export async function isMemberOfCompany(userId: string, companyId: number): Promise<boolean> {
  const rows = await db
    .select({ id: companyMembers.id })
    .from(companyMembers)
    .where(and(eq(companyMembers.userId, userId), eq(companyMembers.companyId, companyId)))
    .limit(1)
  return rows.length > 0
}

export async function hasImported(userId: string, companyId: number): Promise<boolean> {
  const rows = await db
    .select({ id: formationImports.id })
    .from(formationImports)
    .where(and(eq(formationImports.userId, userId), eq(formationImports.companyId, companyId)))
    .limit(1)
  return rows.length > 0
}

export async function loadFlowProposal(userId: string, companyId: number): Promise<FlowFormationProposal | null> {
  if (!(await isMemberOfCompany(userId, companyId))) return null
  if (await hasImported(userId, companyId)) return null
  const [answers, done] = await Promise.all([getAnswers(userId), listDoneSteps(userId)])
  return buildFlowProposal(answers, done)
}

function slugOf(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return `${base || "formule"}-formation`
}

/**
 * Confirmation : crée les prestations des formules (MASQUÉES, à relire avant de les publier) pour l'entreprise de la session.
 * `userId` et `companyId` viennent du serveur (session + requireCompanyMember). Une seule fois par utilisateur et entreprise.
 */
export async function confirmFlowImport(userId: string, companyId: number): Promise<{ ok: boolean; created: number }> {
  if (!(await isMemberOfCompany(userId, companyId))) return { ok: false, created: 0 }
  if (await hasImported(userId, companyId)) return { ok: false, created: 0 }
  const answers = await getAnswers(userId)
  const formules = answers.formules ?? []
  // Tout ou rien. Le marqueur d'abord : un double envoi ne crée pas les prestations deux fois.
  return db.transaction(async (tx) => {
    const marker = await tx.insert(formationImports).values({ userId, companyId }).onConflictDoNothing().returning({ id: formationImports.id })
    if (marker.length === 0) return { ok: false, created: 0 }
    let created = 0
    // Slugs déjà pris dans CETTE entreprise : une prestation existante ne doit pas faire perdre une formule.
    const existing = await tx.select({ slug: services.slug }).from(services).where(eq(services.companyId, companyId))
    const used = new Set<string>(existing.map((s) => s.slug))
    for (const [i, f] of formules.entries()) {
      // Deux noms proches (« Premium » et « Premium + ») donnent le même slug : on suffixe pour n'en perdre aucune.
      const base = slugOf(f.nom)
      let slug = base
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`
      used.add(slug)
      const inserted = await tx
        .insert(services)
        .values({
          companyId,
          name: f.nom,
          slug,
          description: f.contenu || null,
          basePriceCents: f.prixCents,
          durationMin: f.dureeMin,
          sortOrder: 100 + i,
          visible: false,
        })
        .onConflictDoNothing()
        .returning({ id: services.id })
      created += inserted.length
    }
    return { ok: true, created }
  })
}
