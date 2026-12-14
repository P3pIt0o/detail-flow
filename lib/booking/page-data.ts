import "server-only"

/**
 * Données du moteur de réservation V2, partagées par `/reservation` (site, widget
 * historique) et le lien de réservation `/r/<slug>` (L108). Aucun moteur dupliqué :
 * mêmes requêtes bornées au tenant de la requête, même plan de paiement que
 * `createBookingAction`, même configuration de lieu.
 */

import {
  getCategories,
  getOptions,
  getServicePrices,
  getServices,
  getSettings,
  getVehicleTypes,
} from "@/lib/booking/queries"
import { resolveRequestTenant } from "@/lib/tenant"
import { db } from "@/lib/db"
import { bookingPaymentMode, isDepositSettled, isGiftCardOnly, readBookingDeposit } from "@/lib/booking/deposit"
import { canOperateGiftCards } from "@/lib/gift-cards/checkout"
import { bookingSettledByGiftCard, getGiftCardSettings, hasAnyGiftCard } from "@/lib/gift-cards/queries"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { canUseFeature } from "@/lib/licensing/enforce"
import { resolvePaymentPlan, type PaymentPlan } from "@/lib/booking/v2"
import { getLocationConfig } from "@/lib/booking/location"
import { DEFAULT_LOCATION_CONFIG, resolveLocationLabels, toPublicLocation } from "@/lib/booking/location-shared"
import type { PriceMap } from "@/components/booking/shared"

/** Mêmes conditions que `createBookingAction` pour décider d'un paiement en ligne. */
export async function resolveTenantPaymentPlan(settings: { depositType: string; depositValue: number }): Promise<PaymentPlan> {
  const tenant = await resolveRequestTenant()
  const [config, canPay] = tenant
    ? await Promise.all([getCompanyPaymentConfig(tenant.id), canUseFeature(tenant.id, "online_payments")])
    : [null, false]
  const onlineAllowed = canPay && Boolean(config?.paymentsEnabled) && Boolean(config?.canCollect)
  const configured = onlineAllowed ? (config?.paymentMode ?? "none") : "none"
  const mode = tenant ? await bookingPaymentMode(db, tenant.id, configured) : "none"
  return resolvePaymentPlan({
    paymentsReady: mode !== "none",
    mode,
    depositType: settings.depositType,
    depositValue: settings.depositValue,
  })
}

/**
 * L185 — réservation pour laquelle proposer « J'ai une carte cadeau » (page de paiement
 * limitée à la carte), sinon null. `companyId` et `booking` viennent du serveur.
 */
export async function giftCardOnlyBookingId(
  companyId: number,
  booking: { id: number; status: string; totalCents: number; depositCents: number },
): Promise<number | null> {
  try {
    if (booking.status !== "pending_deposit" && booking.status !== "confirmed") return null
    if (booking.totalCents <= 0) return null
    const config = await getCompanyPaymentConfig(companyId)
    if (!config?.paymentsEnabled || !config.canCollect) return null
    const deposit = await readBookingDeposit(db, companyId, booking.id)
    if (isDepositSettled(deposit.status, booking.status)) return null
    const mode = await bookingPaymentMode(db, companyId, config.paymentMode)
    if (!isGiftCardOnly({ mode, depositStatus: deposit.status, depositCents: booking.depositCents })) return null
    if (!(await canOperateGiftCards(companyId))) return null
    if (await bookingSettledByGiftCard(companyId, booking.id)) return null
    const usable = (await getGiftCardSettings(companyId)).enabled || (await hasAnyGiftCard(companyId))
    return usable ? booking.id : null
  } catch {
    // Lien facultatif : il ne doit jamais empêcher d'afficher la réservation.
    return null
  }
}

/** Données de référence (tenant de la requête) + table tarifaire de l'aperçu client. */
export async function loadBookingReferenceData() {
  const [services, categories, vehicleTypes, options, prices, settings] = await Promise.all([
    getServices(),
    getCategories(),
    getVehicleTypes(),
    getOptions(),
    getServicePrices(),
    getSettings(),
  ])
  // Table de correspondance tarifaire pour l'aperçu client (recalcul serveur à la validation).
  const priceMap: PriceMap = {}
  for (const p of prices) {
    priceMap[`${p.serviceId}-${p.vehicleTypeId}`] = { priceCents: p.priceCents, durationMin: p.durationMin }
  }
  return { services, categories, vehicleTypes, options, settings, priceMap }
}

/** Configuration de lieu publique (site standard, widget et lien : identique). */
export async function loadPublicLocation() {
  const tenant = await resolveRequestTenant()
  return {
    ...toPublicLocation(tenant ? await getLocationConfig(tenant.id) : DEFAULT_LOCATION_CONFIG),
    labels: resolveLocationLabels((tenant?.siteContent as { locationLabels?: unknown } | null)?.locationLabels),
  }
}
