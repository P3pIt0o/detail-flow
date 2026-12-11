/**
 * ============================================================================
 *  MOTEUR PROMO (100 % SERVEUR — source de vérité unique)
 * ============================================================================
 *  Toute la logique métier des codes promo vit ici. L'UI n'évalue jamais un
 *  code : elle appelle une Server Action qui délègue à ce module.
 *
 *  V1 : remise pourcentage/fixe, dates, limite globale, activation, minimum de
 *  commande. La structure est volontairement extensible : le champ `rules`
 *  (jsonb) et le point d'entrée unique `validatePromoCode` permettront d'ajouter
 *  plus tard firstBookingOnly, maxUsesPerCustomer, serviceIds, catégories,
 *  types de véhicule, clients ciblés, autoApply... sans refonte du calcul de
 *  prix ni de la réservation.
 * ============================================================================
 */

import "server-only"
import { db } from "@/lib/db"
import { promoCodes } from "@/lib/db/schema"
import { and, eq, sql } from "drizzle-orm"
import type { Quote } from "@/lib/booking/types"
import { contactKey } from "@/lib/flow/automation/rules"

export type PromoDiscountType = "percent" | "fixed"

/** Critères avancés futurs. Non évalués en V1 (réservés pour éviter une migration). */
export type PromoRules = {
  firstBookingOnly?: boolean
  maxUsesPerCustomer?: number
  serviceIds?: number[]
  categoryIds?: number[]
  vehicleTypeIds?: number[]
  customerIds?: number[]
  autoApply?: boolean
  stackingAllowed?: boolean
  /** L152 — offre personnelle : valable uniquement pour la réservation de CE jour (AAAA-MM-JJ). */
  onlyDate?: string
  /** L152 — code créé par Flow pour un seul client (usage unique). */
  personal?: boolean
  /** L152 — e-mail et mobile normalisés du destinataire (clés `contactKey`). */
  contacts?: string[]
}

/** Snapshot durable stocké sur la réservation (jamais recalculé a posteriori). */
export type PromoSnapshot = {
  code: string
  discountType: PromoDiscountType
  discountValue: number
  discountCents: number
}

export type PromoValidationResult =
  | {
      valid: true
      promoCodeId: number
      normalizedCode: string
      discountType: PromoDiscountType
      discountValue: number
      discountCents: number
      /** Prestations visées (code ciblé), `null` pour un code global. Utilisé par l'arbitrage des offres (L20). */
      targetServiceIds: number[] | null
    }
  | { valid: false; reason: PromoInvalidReason }

export type PromoInvalidReason =
  | "empty"
  | "not_found"
  | "inactive"
  | "not_started"
  | "expired"
  | "max_uses"
  | "min_order"
  | "invalid_config"
  | "no_eligible_amount"
  // Code CIBLÉ « certaines prestations » : aucune prestation éligible dans le
  // panier courant. Jamais de repli automatique en promo globale.
  | "not_applicable_services"
  // L20 : une offre automatique non cumulable avec les codes est au moins aussi
  // avantageuse ; le code n'est ni appliqué ni consommé.
  | "not_combinable"
  // L152 : offre personnelle valable pour un seul jour de rendez-vous.
  | "wrong_date"
  // L152 : offre personnelle réservée au client qui l'a reçue.
  | "wrong_customer"

/** Normalise un code : trim + MAJUSCULES (source de vérité serveur). */
export function normalizePromoCode(code: string): string {
  return (code ?? "").trim().toUpperCase()
}

/**
 * Sous-total éligible à la remise, calculé SELON les règles du code.
 *
 *  - Promo GLOBALE (rules absent ou `serviceIds` vide) : comportement historique
 *    INCHANGÉ → services + options (le déplacement n'est jamais remisé). Les
 *    promotions existantes (rules = NULL) restent donc applicables à tout.
 *  - Promo CIBLÉE « certaines prestations » (`rules.serviceIds` non vide) :
 *    assiette = somme du PRIX PRESTATION des seules lignes éligibles. Les
 *    options ET le déplacement sont EXCLUS par défaut (règle LOT C).
 *
 * Dans un panier mixte, seules les lignes dont le `serviceId` est ciblé entrent
 * dans l'assiette : la remise ne touche jamais les lignes non éligibles.
 */
export function computePromoEligibleSubtotal(
  quote: Pick<Quote, "lines" | "servicesCents" | "optionsCents">,
  rules?: PromoRules | null,
): number {
  const serviceIds = rules?.serviceIds
  if (!serviceIds || serviceIds.length === 0) {
    return quote.servicesCents + quote.optionsCents
  }
  const set = new Set(serviceIds)
  return quote.lines.reduce((sum, l) => (set.has(l.serviceId) ? sum + l.priceCents : sum), 0)
}

/** Calcule la remise en centimes, bornée à [0, assiette éligible]. */
export function computeDiscountCents(
  type: PromoDiscountType,
  value: number,
  eligibleSubtotalCents: number,
): number {
  if (eligibleSubtotalCents <= 0) return 0
  let discount = 0
  if (type === "percent") discount = Math.floor((eligibleSubtotalCents * value) / 100)
  else if (type === "fixed") discount = value
  return Math.max(0, Math.min(discount, eligibleSubtotalCents))
}

/**
 * Valide un code (lecture seule, sans consommation) pour un tenant + une assiette.
 * Utilisé pour l'aperçu ("Appliquer") ET revalidé à la création du booking.
 */
export async function validatePromoCode(input: {
  companyId: number
  code: string
  /** Devis courant : l'assiette éligible est recalculée ici selon les règles. */
  quote: Pick<Quote, "lines" | "servicesCents" | "optionsCents">
  now?: Date
  /** Jour du rendez-vous (AAAA-MM-JJ), connu à la création de la réservation : exigé par un code `onlyDate`. */
  date?: string
  /** Client qui réserve, à la création : un code personnel exige l'e-mail ou le mobile du destinataire. */
  contact?: { email?: string; phone?: string }
}): Promise<PromoValidationResult> {
  const normalizedCode = normalizePromoCode(input.code)
  if (!normalizedCode) return { valid: false, reason: "empty" }

  const [row] = await db
    .select()
    .from(promoCodes)
    .where(and(eq(promoCodes.companyId, input.companyId), eq(promoCodes.code, normalizedCode)))
    .limit(1)

  if (!row) return { valid: false, reason: "not_found" }
  if (!row.active) return { valid: false, reason: "inactive" }

  const now = input.now ?? new Date()
  if (row.startsAt && now < row.startsAt) return { valid: false, reason: "not_started" }
  if (row.endsAt && now > row.endsAt) return { valid: false, reason: "expired" }
  if (row.maxUses != null && row.usageCount >= row.maxUses) return { valid: false, reason: "max_uses" }

  // Assiette éligible calculée CÔTÉ SERVEUR à partir des règles du code (jamais
  // fournie par le navigateur) : globale (services+options) ou ciblée (prix des
  // prestations visées, options/déplacement exclus).
  const rules = (row.rules ?? null) as PromoRules | null
  // L152 : un code personnel ne vaut que pour son jour ; à la création (date connue) un autre jour est refusé.
  if (rules?.onlyDate && input.date !== undefined && input.date !== rules.onlyDate) return { valid: false, reason: "wrong_date" }
  // L152 : à la création (date connue), un lien transféré ne donne pas la remise ; sans contact : refus.
  if (rules?.personal && input.date !== undefined) {
    const mine = [contactKey(input.contact?.email, null), contactKey(null, input.contact?.phone)]
    if (!mine.some((k) => k !== null && rules.contacts?.includes(k))) return { valid: false, reason: "wrong_customer" }
  }
  const targeted = Boolean(rules?.serviceIds && rules.serviceIds.length > 0)
  const eligibleSubtotalCents = computePromoEligibleSubtotal(input.quote, rules)

  // Code ciblé mais aucune prestation éligible dans le panier : refus explicite,
  // jamais de bascule silencieuse en promo globale.
  if (targeted && eligibleSubtotalCents <= 0) {
    return { valid: false, reason: "not_applicable_services" }
  }

  // Minimum d'achat évalué sur l'ASSIETTE ÉLIGIBLE (documenté) : services+options
  // pour une promo globale ; prix des prestations ciblées pour une promo ciblée.
  if (row.minOrderCents != null && eligibleSubtotalCents < row.minOrderCents) {
    return { valid: false, reason: "min_order" }
  }

  const type = row.discountType as PromoDiscountType
  const value = row.discountValue
  const configOk =
    (type === "percent" && value >= 1 && value <= 100) || (type === "fixed" && value > 0)
  if (!configOk) return { valid: false, reason: "invalid_config" }

  // Remise bornée à [0, assiette éligible] : remise fixe plafonnée, jamais négatif.
  const discountCents = computeDiscountCents(type, value, eligibleSubtotalCents)
  if (discountCents <= 0) return { valid: false, reason: "no_eligible_amount" }

  const targetServiceIds = targeted ? [...new Set((rules?.serviceIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null
  return { valid: true, promoCodeId: row.id, normalizedCode, discountType: type, discountValue: value, discountCents, targetServiceIds }
}

/**
 * Incrémente le compteur d'utilisation de façon ATOMIQUE, en re-vérifiant dans
 * la même requête l'appartenance au tenant, l'activation et la limite globale.
 * Empêche maxUses=100 de passer à 101 avec deux requêtes concurrentes.
 * Retourne true seulement si l'incrément a réellement eu lieu.
 * `tx` = transaction Drizzle en cours (création du booking).
 */
export async function consumePromoCode(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  companyId: number,
  promoCodeId: number,
  now: Date = new Date(),
): Promise<boolean> {
  const updated = await tx
    .update(promoCodes)
    .set({ usageCount: sql`${promoCodes.usageCount} + 1`, updatedAt: now })
    .where(
      and(
        eq(promoCodes.id, promoCodeId),
        eq(promoCodes.companyId, companyId),
        eq(promoCodes.active, true),
        sql`(${promoCodes.maxUses} IS NULL OR ${promoCodes.usageCount} < ${promoCodes.maxUses})`,
      ),
    )
    .returning({ id: promoCodes.id })
  return updated.length > 0
}
