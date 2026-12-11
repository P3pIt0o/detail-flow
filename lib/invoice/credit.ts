/**
 * ============================================================================
 *  AVOIRS (notes de crédit) — logique PURE et partagée
 * ============================================================================
 *  Fonctions sans I/O (aucun accès DB) : plafond de cumul, validation du motif
 *  et du montant. Utilisées par les actions serveur ET par les tests. Le
 *  serveur reste la seule autorité : ces helpers ne remplacent pas les
 *  vérifications d'appartenance (companyId) faites côté action.
 * ============================================================================
 */

export const CREDIT_NOTE_DOCUMENT_TYPE = "credit_note"
export const INVOICE_DOCUMENT_TYPE = "invoice"

/** Un avoir ne peut être créé que depuis une facture émise ou payée. */
export const CREDITABLE_INVOICE_STATUSES = ["issued", "paid"] as const

export type CreditSummary = {
  /** Total déjà crédité (somme des avoirs ÉMIS), en centimes. */
  creditedCents: number
  /** Montant restant crédité possible (jamais négatif), en centimes. */
  remainingCents: number
  /** true si la facture est intégralement créditée. */
  fullyCredited: boolean
}

/**
 * Récapitule le crédit d'une facture d'origine à partir de son total et des
 * montants des avoirs DÉJÀ ÉMIS. Les montants d'avoir sont stockés POSITIFS.
 */
export function computeCreditSummary(originalTotalCents: number, issuedCreditTotals: number[]): CreditSummary {
  const credited = issuedCreditTotals.reduce((sum, c) => sum + Math.max(0, c), 0)
  const remaining = Math.max(0, originalTotalCents - credited)
  return {
    creditedCents: credited,
    remainingCents: remaining,
    // Intégralement créditée uniquement si la facture a un total positif.
    fullyCredited: originalTotalCents > 0 && credited >= originalTotalCents,
  }
}

/**
 * Un nouvel avoir de `newCreditCents` peut-il être émis sans que le CUMUL des
 * avoirs dépasse le total de la facture d'origine ? (le montant doit aussi être
 * strictement positif). `alreadyIssuedCents` = somme des avoirs déjà émis
 * (hors celui en cours d'émission).
 */
export function canIssueCredit(
  originalTotalCents: number,
  alreadyIssuedCents: number,
  newCreditCents: number,
): { ok: true } | { ok: false; error: string } {
  if (!Number.isFinite(newCreditCents) || newCreditCents <= 0) {
    return { ok: false, error: "Le montant de l'avoir doit être strictement positif." }
  }
  if (alreadyIssuedCents + newCreditCents > originalTotalCents) {
    return {
      ok: false,
      error: "Le cumul des avoirs dépasserait le total de la facture d'origine.",
    }
  }
  return { ok: true }
}

/** Motif d'avoir obligatoire (non vide après trim). Renvoie le motif nettoyé. */
export function validateCreditReason(reason: string | null | undefined): { ok: true; reason: string } | { ok: false; error: string } {
  const cleaned = (reason ?? "").trim()
  if (cleaned.length === 0) {
    return { ok: false, error: "Le motif de l'avoir est obligatoire." }
  }
  return { ok: true, reason: cleaned }
}

/** true si le document est un avoir. */
export function isCreditNote(documentType: string | null | undefined): boolean {
  return documentType === CREDIT_NOTE_DOCUMENT_TYPE
}

/**
 * L107 — part de la remise d'origine portée par un avoir : au prorata du montant
 * des lignes créditées, arrondie au centime. Calculée sur le CUMUL (avoirs déjà
 * émis + celui-ci) : la somme rend exactement la remise d'origine, jamais plus.
 */
export function creditDiscountCents(
  original: { originalDiscountCents: number; originalItemsCents: number },
  creditItemsCents: number,
  alreadyCredited: { itemsCents: number; discountCents: number },
): number {
  const { originalDiscountCents: discount, originalItemsCents: items } = original
  if (!(discount > 0) || !(items > 0)) return 0
  const cumulatedItems = Math.min(items, alreadyCredited.itemsCents + creditItemsCents)
  const cumulatedDiscount = Math.round((discount * cumulatedItems) / items)
  return Math.max(0, Math.min(cumulatedDiscount, discount) - alreadyCredited.discountCents)
}

export type CreditLineAmount = { kind: string; quantity: number; unitPriceCents: number }

/** Données figées nécessaires au calcul de la remise d'un avoir (serveur ET écran). */
export type CreditDiscountBasis = {
  originalDiscountCents: number
  originalLines: CreditLineAmount[]
  /** Lignes et remise des avoirs DÉJÀ ÉMIS sur la même facture. */
  issuedLines: CreditLineAmount[]
  issuedDiscountCents: number
}

/**
 * Remise d'un avoir. Le déplacement n'est pas remisé à la facturation (L20) : il
 * est exclu du prorata, sauf si la remise d'origine dépasse les autres lignes
 * (remise saisie à la main, qui porte alors aussi sur le déplacement).
 */
export function creditNoteDiscountCents(basis: CreditDiscountBasis, creditLines: CreditLineAmount[]): number {
  const sum = (lines: CreditLineAmount[], withTravel: boolean) =>
    lines.reduce((total, l) => (!withTravel && l.kind === "travel" ? total : total + l.quantity * l.unitPriceCents), 0)
  const withTravel = basis.originalDiscountCents > sum(basis.originalLines, false)
  return creditDiscountCents(
    { originalDiscountCents: basis.originalDiscountCents, originalItemsCents: sum(basis.originalLines, withTravel) },
    sum(creditLines, withTravel),
    { itemsCents: sum(basis.issuedLines, withTravel), discountCents: basis.issuedDiscountCents },
  )
}

/* -------------------------------------------------------------------------- */
/*  Plafonnement PAR LIGNE (avoirs partiels multiples)                        */
/* -------------------------------------------------------------------------- */

/**
 * Quantité encore créditable d'une ligne d'origine : quantité facturée moins la
 * quantité déjà créditée (avoirs émis) sur cette même ligne. Jamais négative.
 */
export function remainingLineQuantity(originalQty: number, alreadyCreditedQty: number): number {
  const orig = Math.max(0, Math.floor(originalQty))
  const done = Math.max(0, Math.floor(alreadyCreditedQty))
  return Math.max(0, orig - done)
}

/**
 * Ramène une quantité d'avoir demandée dans les limites : entière, positive, et
 * bornée par la quantité encore créditable de la ligne d'origine. Utilisé côté
 * serveur pour empêcher tout dépassement, y compris cumul de plusieurs avoirs.
 */
export function clampCreditLineQuantity(
  requestedQty: number,
  originalQty: number,
  alreadyCreditedQty: number,
): number {
  const remaining = remainingLineQuantity(originalQty, alreadyCreditedQty)
  const q = Number.isFinite(requestedQty) ? Math.max(0, Math.floor(requestedQty)) : 0
  return Math.min(q, remaining)
}

/**
 * Prix unitaire d'avoir borné : ne peut jamais dépasser le prix unitaire de la
 * ligne d'origine (on ne crédite pas plus cher que ce qui a été facturé), ni
 * être négatif.
 */
export function clampCreditUnitPrice(requestedUnitPriceCents: number, originalUnitPriceCents: number): number {
  const cap = Math.max(0, Math.round(originalUnitPriceCents))
  const v = Number.isFinite(requestedUnitPriceCents) ? Math.max(0, Math.round(requestedUnitPriceCents)) : 0
  return Math.min(v, cap)
}
