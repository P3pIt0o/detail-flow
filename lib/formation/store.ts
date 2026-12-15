import "server-only"
/**
 * L175 — Accès base du centre de formation. RÈGLE : `userId` vient TOUJOURS de la session serveur
 * (`getFormationUser`), jamais d'un formulaire, d'une URL ou du navigateur. Toute requête filtre `userId`.
 * Aucune donnée d'entreprise (tenant) n'est lue ou écrite ici.
 */
import { createHmac, timingSafeEqual } from "node:crypto"
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { formationAnswers, formationChecks, formationProgress, user } from "@/lib/db/schema"
import { nextStep, parseAnswer, parseCheck, parseStepKey } from "./progress"
import { stepPath } from "./seo"
import type { Answers } from "./types"

/**
 * Ticket demandé à l'inscription : double confirmation. La case n'inscrit personne tout de suite ; le choix part,
 * signé, dans un lien envoyé à la seule adresse concernée. L'abonnement n'a lieu qu'au clic sur ce lien.
 */
const TICKET_TTL_MS = 24 * 60 * 60 * 1000

export type TicketChoice = { email: string; country: string | null; firstName: string | null }

function ticketSignature(body: string, secret: string): string {
  return createHmac("sha256", secret).update(`formation-ticket:${body}`).digest("base64url")
}

/** Jeton autonome (adresse, pays, prénom, échéance), signé : il ne dépend pas de la connexion. Null sans secret. */
export function signTicketChoice(
  email: string,
  country: string | null,
  now = Date.now(),
  secret = process.env.BETTER_AUTH_SECRET,
  firstName: string | null = null,
): string | null {
  if (!secret) return null
  const body = Buffer.from(JSON.stringify({ m: email.trim().toLowerCase(), p: country, f: firstName, e: now + TICKET_TTL_MS })).toString("base64url")
  return `${body}.${ticketSignature(body, secret)}`
}

export function readTicketChoice(token: unknown, now = Date.now(), secret = process.env.BETTER_AUTH_SECRET): TicketChoice | null {
  if (!secret || typeof token !== "string") return null
  const [body, signature, ...rest] = token.split(".")
  if (!body || !signature || rest.length) return null
  const expected = Buffer.from(ticketSignature(body, secret))
  const received = Buffer.from(signature)
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString()) as { m?: unknown; p?: unknown; f?: unknown; e?: unknown }
    if (typeof v.m !== "string" || typeof v.e !== "number" || v.e < now) return null
    return { email: v.m, country: typeof v.p === "string" ? v.p : null, firstName: typeof v.f === "string" ? v.f : null }
  } catch {
    return null
  }
}

export async function listDoneSteps(userId: string): Promise<Set<string>> {
  const rows = await db.select({ stepKey: formationProgress.stepKey }).from(formationProgress).where(eq(formationProgress.userId, userId))
  return new Set(rows.map((r) => r.stepKey))
}

export async function listChecks(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ stepKey: formationChecks.stepKey, itemKey: formationChecks.itemKey })
    .from(formationChecks)
    .where(eq(formationChecks.userId, userId))
  return new Set(rows.map((r) => `${r.stepKey}/${r.itemKey}`))
}

export async function getAnswers(userId: string): Promise<Answers> {
  const rows = await db.select({ key: formationAnswers.key, value: formationAnswers.value }).from(formationAnswers).where(eq(formationAnswers.userId, userId))
  const out: Record<string, unknown> = {}
  for (const r of rows) {
    // Relecture par la même validation : une valeur abîmée en base n'est jamais affichée telle quelle.
    const parsed = parseAnswer(r.key, r.value)
    if (parsed) out[parsed.key] = parsed.value
  }
  return out as Answers
}

export async function markStepDone(userId: string, stepKey: unknown): Promise<boolean> {
  const step = parseStepKey(stepKey)
  if (!step) return false
  await db.insert(formationProgress).values({ userId, stepKey: step.key }).onConflictDoNothing()
  return true
}

export async function unmarkStepDone(userId: string, stepKey: unknown): Promise<boolean> {
  const step = parseStepKey(stepKey)
  if (!step) return false
  await db.delete(formationProgress).where(and(eq(formationProgress.userId, userId), eq(formationProgress.stepKey, step.key)))
  return true
}

export async function setCheck(userId: string, stepKey: unknown, itemKey: unknown, checked: boolean): Promise<boolean> {
  const c = parseCheck(stepKey, itemKey)
  if (!c) return false
  if (checked) {
    await db.insert(formationChecks).values({ userId, stepKey: c.stepKey, itemKey: c.itemKey }).onConflictDoNothing()
  } else {
    await db
      .delete(formationChecks)
      .where(and(eq(formationChecks.userId, userId), eq(formationChecks.stepKey, c.stepKey), eq(formationChecks.itemKey, c.itemKey)))
  }
  return true
}

export async function saveAnswer(userId: string, key: unknown, value: unknown): Promise<boolean> {
  const a = parseAnswer(key, value)
  if (!a) return false
  await db
    .insert(formationAnswers)
    .values({ userId, key: a.key, value: a.value })
    .onConflictDoUpdate({ target: [formationAnswers.userId, formationAnswers.key], set: { value: a.value, updatedAt: new Date() } })
  return true
}

/**
 * L179 — Célébration « une seule fois par compte » : vrai uniquement pour la demande qui crée le marqueur.
 * `fete:*` n'est pas dans la liste blanche des réponses : le navigateur ne peut pas l'écrire, `getAnswers` l'ignore.
 */
export async function claimCelebration(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .insert(formationAnswers)
    .values({ userId, key: `fete:${id}`, value: true })
    .onConflictDoNothing()
    .returning({ id: formationAnswers.id })
  return rows.length > 0
}

/**
 * Ticket hebdomadaire : prochaine étape des seules adresses qui ont commencé la formation. Seule lecture par
 * adresse : la liste vient de l'audience construite par le serveur (envoi programmé), jamais du navigateur.
 */
export async function nextStepsForTicket(emails: readonly string[]): Promise<Map<string, { title: string; href: string }>> {
  const out = new Map<string, { title: string; href: string }>()
  if (emails.length === 0) return out
  const accounts = await db
    .select({ userId: user.id, email: user.email })
    .from(user)
    .where(inArray(sql`lower(${user.email})`, [...emails]))
  if (accounts.length === 0) return out
  const ids = accounts.map((a) => a.userId)
  const [progress, checks, answers] = await Promise.all([
    db.select({ userId: formationProgress.userId, stepKey: formationProgress.stepKey }).from(formationProgress).where(inArray(formationProgress.userId, ids)),
    db.select({ userId: formationChecks.userId }).from(formationChecks).where(inArray(formationChecks.userId, ids)),
    db.select({ userId: formationAnswers.userId }).from(formationAnswers).where(inArray(formationAnswers.userId, ids)),
  ])
  const started = new Set([...progress, ...checks, ...answers].map((r) => r.userId))
  for (const a of accounts) {
    if (!started.has(a.userId)) continue
    const step = nextStep(new Set(progress.filter((p) => p.userId === a.userId).map((p) => p.stepKey)))
    if (step) out.set(a.email.toLowerCase(), { title: step.title, href: stepPath(step.key) })
  }
  return out
}
