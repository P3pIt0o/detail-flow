import "server-only"
/**
 * L175 — Accès base du centre de formation. RÈGLE : `userId` vient TOUJOURS de la session serveur
 * (`getFormationUser`), jamais d'un formulaire, d'une URL ou du navigateur. Toute requête filtre `userId`.
 * Aucune donnée d'entreprise (tenant) n'est lue ou écrite ici.
 */
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { formationAnswers, formationChecks, formationProgress } from "@/lib/db/schema"
import { parseAnswer, parseCheck, parseStepKey } from "./progress"
import type { Answers } from "./types"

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
