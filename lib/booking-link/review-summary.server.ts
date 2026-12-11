import "server-only"

/**
 * L157 — Avis de la page publique et résumé stocké (`review_summaries`).
 *
 * ISOLATION : `companyId` vient toujours d'une résolution serveur (tenant de la
 * requête publique ou session de l'admin) et filtre chaque requête.
 *
 * Le résumé est régénéré APRÈS la réponse (jamais pendant l'enregistrement d'un
 * avis), au plus UNE fois par jour et par entreprise. La réservation du créneau
 * du jour est atomique : elle sert de verrou anti-doublon. Table lue en SQL
 * direct : absente (migration non jouée), rien ne casse.
 */
import { and, desc, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { reviews } from "@/lib/db/schema"
import { modelCaller, parseJsonObject, type AskModel } from "@/lib/flow/ai/client"
import { getReviewsSourceConfig } from "@/lib/reviews/config"
import {
  buildSummaryPrompt,
  canSummarize,
  MAX_REVIEWS_SENT,
  parseStoredPoints,
  reviewsFingerprint,
  validateSummary,
  writtenReviews,
  type SummaryPoint,
} from "./review-summary"

/** Une régénération par jour et par entreprise. */
export const MAX_SUMMARY_CALLS_PER_DAY = 1

export type PublicReview = { id: number; authorName: string; rating: number; text: string }

export type PublicReviews = {
  average: number
  count: number
  latest: PublicReview
  reviews: PublicReview[]
  /** `latestOnly` : la limite d'envoi a écarté des avis commentés plus anciens. */
  summary: { text: string; points: SummaryPoint[]; count: number; latestOnly: boolean; updatedAt: string | null } | null
  /** Les avis ont changé depuis le résumé et le créneau du jour est libre : la page relance la régénération différée. */
  summaryStale: boolean
}

type SummaryRow = {
  summary: string | null
  points: unknown
  fingerprint: string | null
  reviewCount: number
  hidden: boolean
  generatedAt: Date | string | null
  attemptDay: string | null
  attempts: number | null
}

const today = () => new Date().toISOString().slice(0, 10)

function visibleReviews(companyId: number) {
  return db
    .select({ id: reviews.id, authorName: reviews.authorName, rating: reviews.rating, text: reviews.text })
    .from(reviews)
    .where(and(eq(reviews.companyId, companyId), eq(reviews.visible, true)))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
}

/** `undefined` : table absente ou illisible ; `null` : aucune ligne pour l'entreprise. */
async function readSummaryRow(companyId: number): Promise<SummaryRow | null | undefined> {
  try {
    const result = await db.execute(
      sql`SELECT summary, points, fingerprint, "reviewCount", hidden, "generatedAt", "attemptDay", attempts FROM review_summaries WHERE "companyId" = ${companyId} LIMIT 1`,
    )
    return ((result as unknown as { rows?: SummaryRow[] }).rows?.[0] as SummaryRow | undefined) ?? null
  } catch {
    return undefined
  }
}

const slotTaken = (row: SummaryRow | null | undefined) =>
  !!row && row.attemptDay === today() && (row.attempts ?? 0) >= MAX_SUMMARY_CALLS_PER_DAY

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Avis manuels visibles ; `null` si aucun, si la source est Google ou en cas d'erreur. */
export async function loadPublicReviews(companyId: number): Promise<PublicReviews | null> {
  try {
    if ((await getReviewsSourceConfig(companyId)).source === "google") return null
    const rows: PublicReview[] = await visibleReviews(companyId)
    if (rows.length === 0) return null
    const row = await readSummaryRow(companyId)
    // Case décochée : rien n'est publié. Le dernier résumé reste affiché tant qu'il reste assez d'avis commentés.
    const shown = !!row && !row.hidden && !!row.summary && canSummarize(rows)
    const stale =
      row !== undefined &&
      !row?.hidden &&
      canSummarize(rows) &&
      row?.fingerprint !== reviewsFingerprint(rows) &&
      !slotTaken(row)
    return {
      average: Math.round((rows.reduce((sum, r) => sum + r.rating, 0) / rows.length) * 10) / 10,
      count: rows.length,
      latest: rows[0],
      reviews: rows,
      summary: shown
        ? {
            text: row.summary as string,
            points: parseStoredPoints(row.points),
            count: row.reviewCount,
            latestOnly: row.reviewCount >= MAX_REVIEWS_SENT && rows.filter((r) => r.text.trim()).length > row.reviewCount,
            updatedAt: toIso(row.generatedAt),
          }
        : null,
      summaryStale: stale,
    }
  } catch {
    console.error("[avis] lecture_indisponible")
    return null
  }
}

/**
 * Réserve atomiquement l'appel payant du jour pour l'entreprise : la deuxième
 * demande du même jour (ou simultanée) est refusée.
 */
async function claimSummaryCall(companyId: number): Promise<boolean> {
  const day = today()
  const result = await db.execute(sql`
    INSERT INTO review_summaries ("companyId", "attemptDay", attempts)
    VALUES (${companyId}, ${day}, 1)
    ON CONFLICT ("companyId") DO UPDATE SET
      attempts = CASE WHEN review_summaries."attemptDay" = ${day} THEN review_summaries.attempts + 1 ELSE 1 END,
      "attemptDay" = ${day}
    WHERE review_summaries."attemptDay" IS DISTINCT FROM ${day} OR review_summaries.attempts < ${MAX_SUMMARY_CALLS_PER_DAY}
    RETURNING "companyId"
  `)
  return ((result as unknown as { rows?: unknown[] }).rows?.length ?? 0) > 0
}

/** Régénère le résumé si les avis visibles ont changé et si le créneau du jour est libre. Ne lève jamais. */
export async function refreshReviewSummary(companyId: number, ask: AskModel | null = modelCaller()): Promise<void> {
  try {
    if (!ask) return
    const rows = await visibleReviews(companyId)
    if (!canSummarize(rows)) return
    const row = await readSummaryRow(companyId)
    if (row === undefined || row?.hidden || slotTaken(row)) return
    const fingerprint = reviewsFingerprint(rows)
    if (row?.fingerprint === fingerprint) return

    // Un échec consomme le créneau du jour : pas de boucle d'appels.
    if (!(await claimSummaryCall(companyId))) return
    const { system, user } = buildSummaryPrompt(rows)
    const content = validateSummary(parseJsonObject(await ask(system, user)), rows)
    if (!content) return
    // Case décochée, ou avis masqué / modifié pendant la rédaction : rien n'est enregistré.
    if ((await readSummaryRow(companyId))?.hidden) return
    if (reviewsFingerprint(await visibleReviews(companyId)) !== fingerprint) return

    const points = JSON.stringify(content.points)
    const count = writtenReviews(rows).length
    await db.execute(sql`
      INSERT INTO review_summaries ("companyId", summary, points, fingerprint, "reviewCount", "generatedAt", "updatedAt")
      VALUES (${companyId}, ${content.summary}, ${points}::jsonb, ${fingerprint}, ${count}, NOW(), NOW())
      ON CONFLICT ("companyId") DO UPDATE SET
        summary = EXCLUDED.summary, points = EXCLUDED.points, fingerprint = EXCLUDED.fingerprint,
        "reviewCount" = EXCLUDED."reviewCount", "generatedAt" = NOW(), "updatedAt" = NOW()
    `)
  } catch {
    console.error("[avis] resume_indisponible")
  }
}

/**
 * Retire le résumé stocké (avis masqué, modifié ou supprimé : il pouvait le citer).
 * Le quota du jour n'est pas touché. Table absente : rien à retirer.
 */
export async function clearReviewSummary(companyId: number): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE review_summaries SET summary = NULL, points = '[]'::jsonb, fingerprint = NULL, "updatedAt" = NOW()
      WHERE "companyId" = ${companyId}
    `)
  } catch {
    console.error("[avis] resume_non_retire")
  }
}

/** Réglage « Afficher le résumé des avis » (affiché par défaut). */
export async function isReviewSummaryShown(companyId: number): Promise<boolean> {
  return !(await readSummaryRow(companyId))?.hidden
}

/** Masque ou réaffiche le résumé. `false` si la table n'existe pas encore. */
export async function setReviewSummaryHidden(companyId: number, hidden: boolean): Promise<boolean> {
  try {
    await db.execute(sql`
      INSERT INTO review_summaries ("companyId", hidden, "updatedAt")
      VALUES (${companyId}, ${hidden}, NOW())
      ON CONFLICT ("companyId") DO UPDATE SET hidden = EXCLUDED.hidden, "updatedAt" = NOW()
    `)
    return true
  } catch {
    console.error("[avis] reglage_indisponible")
    return false
  }
}
