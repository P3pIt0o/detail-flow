/**
 * ============================================================================
 *  MOTEUR DE PRIX (100 % SERVEUR — source de vérité)
 * ============================================================================
 *  Le prix affiché côté client n'est qu'indicatif : ce module recalcule TOUT
 *  à partir de la base de données au moment de la réservation. Aucun montant
 *  fourni par le client n'est jamais utilisé pour le total facturé.
 * ============================================================================
 */

import "server-only"
import {
  getServices,
  getVehicleTypes,
  getOptions,
  getServicePrices,
  getCategories,
  type Settings,
} from "./queries"
import { applyHeadlightDiscount, hasLineDiscounts, isHeadlightOption, isWashService, withServiceKinds } from "./line-discounts"
import type { AppliedPromo, BookingSelection, Quote, QuoteLine, TravelResult } from "./types"

/** Calcule le montant de l'acompte selon la configuration. */
export function computeDeposit(totalCents: number, settings: Settings): number {
  switch (settings.depositType) {
    case "fixed":
      return Math.min(settings.depositValue, totalCents)
    case "percent":
    case "percentage":
      return Math.round((totalCents * settings.depositValue) / 100)
    default:
      return 0
  }
}

/**
 * L159 : remise « phares -10 % avec une formule de lavage », réservée au tenant Cleanyzer.
 * Le tenant est passé par l'appelant (déjà résolu côté serveur, jamais fourni par le client).
 * Option phares sélectionnée mais tenant absent : la règle ne peut pas être évaluée, on lève
 * une erreur (la réservation échoue) plutôt que de facturer un autre montant que l'écran.
 */
async function applyTenantLineDiscounts(
  lines: QuoteLine[],
  servicesList: { id: number; slug?: string | null; categoryId?: number | null }[],
  optionsList: { id: number; slug?: string | null; name: string }[],
  tenant: { customSiteKey?: string | null } | null | undefined,
): Promise<void> {
  const headlightIds = new Set(optionsList.filter(isHeadlightOption).map((o) => o.id))
  if (!lines.some((l) => l.options.some((o) => headlightIds.has(o.optionId)))) return
  if (!tenant) throw new Error("Remise phares : entreprise non fournie, devis impossible.")
  if (!hasLineDiscounts(tenant.customSiteKey)) return
  // Catégories lues seulement quand la règle s'applique et qu'une prestation du panier en a une.
  const inCart = new Set(lines.map((l) => l.serviceId))
  const needsCategories = servicesList.some((s) => inCart.has(s.id) && s.categoryId != null)
  const kinded = new Map(withServiceKinds(servicesList, needsCategories ? await getCategories() : []).map((s) => [s.id, s]))
  const discountable = lines.map((l) => ({
    uid: l.uid,
    isWash: isWashService(kinded.get(l.serviceId) ?? {}),
    options: l.options.map((o) => ({ ...o, isHeadlight: headlightIds.has(o.optionId) })),
  }))
  if (applyHeadlightDiscount(discountable) === 0) return
  lines.forEach((l, i) => {
    l.options = discountable[i].options.map(({ optionId, optionName, priceCents, durationMin }) => ({ optionId, optionName, priceCents, durationMin }))
    l.lineTotalCents = l.priceCents + l.options.reduce((s, o) => s + o.priceCents, 0)
  })
}

/**
 * Construit un devis complet et vérifié à partir des sélections client.
 * `travel` est optionnel (l'adresse peut être saisie plus tard dans le tunnel).
 */
export async function buildQuote(
  selections: BookingSelection[],
  settings: Settings,
  travel: TravelResult | null,
  /** Promo déjà validée côté serveur (jamais fournie par le client). */
  promo: AppliedPromo | null = null,
  /** Entreprise déjà résolue côté serveur (L159 : règles de remise propres au site). */
  tenant?: { customSiteKey?: string | null } | null,
): Promise<Quote> {
  // On charge les référentiels une seule fois puis on les indexe.
  const [servicesList, vehiclesList, optionsList, pricesList] = await Promise.all([
    getServices(),
    getVehicleTypes(),
    getOptions(),
    getServicePrices(),
  ])

  const serviceById = new Map(servicesList.map((s) => [s.id, s]))
  const vehicleById = new Map(vehiclesList.map((v) => [v.id, v]))
  const optionById = new Map(optionsList.map((o) => [o.id, o]))
  const priceByKey = new Map(pricesList.map((p) => [`${p.serviceId}-${p.vehicleTypeId}`, p]))

  const lines: QuoteLine[] = []

  for (const sel of selections) {
    const service = serviceById.get(sel.serviceId)
    const vehicle = vehicleById.get(sel.vehicleTypeId)
    if (!service || !vehicle) continue // sélection invalide ignorée

    // Tarif véhicule spécifique, sinon repli sur le prix de base.
    const priceRow = priceByKey.get(`${sel.serviceId}-${sel.vehicleTypeId}`)
    const priceCents = priceRow?.priceCents ?? service.basePriceCents
    const durationMin = priceRow?.durationMin ?? service.durationMin

    // Options (dédoublonnées).
    const seen = new Set<number>()
    const lineOptions = []
    for (const optId of sel.optionIds) {
      if (seen.has(optId)) continue
      seen.add(optId)
      const opt = optionById.get(optId)
      if (!opt) continue
      lineOptions.push({
        optionId: opt.id,
        optionName: opt.name,
        priceCents: opt.priceCents,
        durationMin: opt.durationMin,
      })
    }

    const optionsCents = lineOptions.reduce((sum, o) => sum + o.priceCents, 0)
    const optionsDuration = lineOptions.reduce((sum, o) => sum + o.durationMin, 0)

    lines.push({
      uid: sel.uid,
      serviceId: service.id,
      serviceName: service.name,
      vehicleTypeId: vehicle.id,
      vehicleTypeName: vehicle.name,
      priceCents,
      durationMin,
      options: lineOptions,
      lineTotalCents: priceCents + optionsCents,
      lineDurationMin: durationMin + optionsDuration,
    })
  }

  await applyTenantLineDiscounts(lines, servicesList, optionsList, tenant)

  const servicesCents = lines.reduce((sum, l) => sum + l.priceCents, 0)
  const optionsCents = lines.reduce(
    (sum, l) => sum + l.options.reduce((s, o) => s + o.priceCents, 0),
    0,
  )
  const totalDurationMin = lines.reduce((sum, l) => sum + l.lineDurationMin, 0)
  const travelFeeCents = travel?.ok ? travel.feeCents : 0

  const subtotalCents = servicesCents + optionsCents
  // Assiette remisable = services + options (le déplacement n'est jamais remisé).
  const eligibleSubtotalCents = subtotalCents
  // Remise bornée à l'assiette éligible : jamais de total négatif.
  const discountCents = promo ? Math.max(0, Math.min(promo.discountCents, eligibleSubtotalCents)) : 0
  const appliedPromo: AppliedPromo | null = promo ? { ...promo, discountCents } : null
  const totalCents = subtotalCents + travelFeeCents - discountCents
  const depositCents = computeDeposit(totalCents, settings)

  return {
    lines,
    servicesCents,
    optionsCents,
    travelFeeCents,
    subtotalCents,
    eligibleSubtotalCents,
    discountCents,
    promo: appliedPromo,
    totalCents,
    depositCents,
    totalDurationMin,
    travel,
  }
}
