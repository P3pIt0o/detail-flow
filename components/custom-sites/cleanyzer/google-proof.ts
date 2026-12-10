/**
 * L79 — Preuve sociale Google de Cleanyzer en direct (rendu serveur uniquement).
 * Note et nombre d'avis viennent ENSEMBLE de Google (fiche en cache, ~1 h) ; sinon tous deux du
 * repli écrit à la main (BRAND). Jamais de mélange. Ne lève jamais d'exception.
 */

import { BRAND } from "./content"

export type ClzGoogleProof = { rating: number; reviewCount: number }

type LiveRating = { rating: number; reviewCount?: number | null } | null | undefined
export type ClzRatingFetcher = (companyId: number) => Promise<LiveRating>

/** Valeurs écrites à la main, utilisées si Google ne répond pas ou si aucun établissement n'est relié. */
export const CLZ_GOOGLE_PROOF_FALLBACK: ClzGoogleProof = {
  rating: BRAND.googleRating ?? 5,
  reviewCount: BRAND.googleReviewCount ?? 0,
}

export function pickGoogleProof(live: LiveRating): ClzGoogleProof {
  if (
    live &&
    typeof live.rating === "number" &&
    Number.isFinite(live.rating) &&
    typeof live.reviewCount === "number" &&
    Number.isInteger(live.reviewCount) &&
    live.reviewCount > 0
  ) {
    return { rating: live.rating, reviewCount: live.reviewCount }
  }
  return CLZ_GOOGLE_PROOF_FALLBACK
}

/* -------------------------------------------------------------------------- */
/*  L159 — Avis Google en direct (bandeau sous « Ils ont adoré le résultat »)    */
/* -------------------------------------------------------------------------- */

export const CLZ_MAX_LIVE_REVIEWS = 5

export type ClzLiveReview = { id: string; author: string; rating: number; text: string; when: string | null }
export type ClzLiveReviews = { rating: number; reviewCount: number | null; url: string | null; reviews: ClzLiveReview[] }

type LiveReviewsInput =
  | {
      rating: number | null
      userRatingCount: number | null
      googleMapsUri: string | null
      reviews: { name: string; rating: number; text: string | null; authorName: string | null; relativePublishTime: string | null }[]
    }
  | null
  | undefined
export type ClzReviewsFetcher = (companyId: number) => Promise<LiveReviewsInput>

/**
 * Avis réels uniquement (texte non vide, note 1 à 5), 5 au plus ; jamais de repli écrit à la main.
 * Retourne null (bandeau masqué) si Google ne répond pas, ne donne aucune note ou aucun avis.
 */
export function pickLiveReviews(live: LiveReviewsInput): ClzLiveReviews | null {
  if (!live || typeof live.rating !== "number" || !Number.isFinite(live.rating)) return null
  const reviews = (live.reviews ?? [])
    .filter((r) => typeof r.text === "string" && r.text.trim().length > 0 && Number.isFinite(r.rating) && r.rating >= 1 && r.rating <= 5)
    .slice(0, CLZ_MAX_LIVE_REVIEWS)
    .map((r) => ({ id: r.name, author: r.authorName?.trim().split(/\s+/)[0] || "Client Google", rating: r.rating, text: (r.text as string).trim(), when: r.relativePublishTime }))
  if (reviews.length === 0) return null
  const count = typeof live.userRatingCount === "number" && Number.isInteger(live.userRatingCount) && live.userRatingCount > 0 ? live.userRatingCount : null
  return { rating: live.rating, reviewCount: count, url: live.googleMapsUri ?? null, reviews }
}

/** `companyId` : résolu côté serveur (tenant). Ne lève jamais ; null = bandeau masqué. */
export async function getClzLiveReviews(companyId: number | undefined, fetcher?: ClzReviewsFetcher): Promise<ClzLiveReviews | null> {
  if (companyId == null) return null
  try {
    const get: ClzReviewsFetcher =
      fetcher ??
      (async (cid) => {
        // Imports différés : "server-only" n'est chargé que lorsqu'un tenant est présent.
        const { getReviewsSourceConfig } = await import("@/lib/reviews/config")
        const { getGooglePlaceDetails } = await import("@/lib/reviews/google-places")
        const config = await getReviewsSourceConfig(cid)
        if (!config.googlePlaceId) return null
        const res = await getGooglePlaceDetails(config.googlePlaceId, { languageCode: "fr" })
        return res.ok ? res.data : null
      })
    return pickLiveReviews(await get(companyId))
  } catch {
    return null
  }
}

/** `companyId` : résolu côté serveur (data.tenant.id). Sans tenant (aperçu) : repli direct. */
export async function getClzGoogleProof(companyId: number | undefined, fetcher?: ClzRatingFetcher): Promise<ClzGoogleProof> {
  if (companyId == null) return CLZ_GOOGLE_PROOF_FALLBACK
  try {
    // Import différé : "server-only" n'est chargé que lorsqu'un tenant est présent.
    const get = fetcher ?? (await import("@/lib/reviews/public")).getTenantGoogleRating
    return pickGoogleProof(await get(companyId))
  } catch {
    return CLZ_GOOGLE_PROOF_FALLBACK
  }
}
