import "server-only"

/**
 * L158 — Mémorisation de la fermeture de la fenêtre « offre de lancement ».
 *
 * Une ligne par (entreprise, utilisateur) dans `launch_offer_dismissals`. SQL paramétré, TOUJOURS filtré par
 * companyId ET userId, que l'appelant tire de `requireCompanyMember()` (jamais du navigateur).
 * Ne lève jamais : table absente (migration non appliquée) ou base indisponible → lecture « déjà fermée »
 * (la fenêtre n'est pas affichée, aucune boucle) et écriture `false`.
 */

import type { Pool } from "pg"
import { pool as defaultPool } from "@/lib/db"
import {
  SubscriptionError,
  assertCompanyEligibleForSubscription,
  type CompanyBillingState,
  type SubscriptionStore,
} from "@/lib/billing/subscription-core"

type Queryable = Pick<Pool, "query">

/**
 * Entreprise à qui proposer l'offre : uniquement si le Checkout l'accepterait (jamais abonnée, Lifetime ou
 * Fondateur). `null` sinon. `companyId` vient de `requireCompanyMember()`.
 */
export async function findLaunchOfferCompany(
  companyId: number,
  store: Pick<SubscriptionStore, "getCompany" | "hasLifetimeLicense">,
): Promise<CompanyBillingState | null> {
  const company = await store.getCompany(companyId)
  if (!company) return null
  const hasLifetimeLicense = await store.hasLifetimeLicense(companyId)
  try {
    assertCompanyEligibleForSubscription(company, { hasLifetimeLicense })
  } catch (err) {
    if (err instanceof SubscriptionError) return null
    throw err
  }
  return company
}

export function isMissingLaunchOfferTable(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return (e?.code ?? e?.cause?.code) === "42P01"
}

function logFailure(err: unknown, what: string): void {
  console.error(
    isMissingLaunchOfferTable(err)
      ? "[offre-lancement] table absente (migration L158 non appliquée)"
      : `[offre-lancement] ${what} impossible`,
    err instanceof Error ? err.message : err,
  )
}

/** `true` si la fenêtre a déjà été fermée par cet utilisateur pour cette entreprise — ou si on ne peut pas le savoir. */
export async function isLaunchOfferDismissed(
  companyId: number,
  userId: string,
  db: Queryable = defaultPool,
): Promise<boolean> {
  try {
    const { rows } = await db.query(
      `SELECT 1 FROM "launch_offer_dismissals" WHERE "companyId" = $1 AND "userId" = $2 LIMIT 1`,
      [companyId, userId],
    )
    return rows.length > 0
  } catch (err) {
    logFailure(err, "lecture")
    return true
  }
}

/** Mémorise la fermeture. Idempotent (double clic, deux onglets). `false` si l'écriture a échoué. */
export async function dismissLaunchOffer(
  companyId: number,
  userId: string,
  db: Queryable = defaultPool,
): Promise<boolean> {
  try {
    await db.query(
      `INSERT INTO "launch_offer_dismissals" ("companyId", "userId") VALUES ($1, $2)
        ON CONFLICT ("companyId", "userId") DO NOTHING`,
      [companyId, userId],
    )
    return true
  } catch (err) {
    logFailure(err, "écriture")
    return false
  }
}
