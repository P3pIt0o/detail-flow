"use server"

/**
 * L74 — Achat public d'une carte cadeau. Le tenant est résolu CÔTÉ SERVEUR
 * (jamais fourni par le navigateur) ; montant, réglages et droits sont relus
 * en base ; la carte n'est créée que par le webhook signé après paiement.
 */

import { headers } from "next/headers"
import { resolvePublicRequestTenant, tenantAcceptsBookings } from "@/lib/tenant"
import { withTenant } from "@/lib/tenant-link"
import { isGiftPurchaseRateLimited } from "@/lib/booking/rate-limit"
import { startGiftCardPurchase } from "@/lib/gift-cards/checkout"

export type StartGiftPurchaseActionResult =
  | { ok: true; clientSecret: string; connectedAccountId: string }
  | { ok: false; error: string }

export async function startGiftPurchaseAction(input: {
  amountCents: number
  buyerName: string
  buyerEmail: string
  recipientName: string
  recipientEmail: string
  message: string
}): Promise<StartGiftPurchaseActionResult> {
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) return { ok: false, error: "Page introuvable." }
  // Pas de vente si l'entreprise ne prend plus de réservations.
  if (!tenantAcceptsBookings(tenant)) return { ok: false, error: "Les cartes cadeaux ne sont pas disponibles." }
  const h = await headers()
  if (await isGiftPurchaseRateLimited(h)) {
    return { ok: false, error: "Trop de tentatives. Merci de réessayer dans quelques minutes." }
  }
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000"
  const proto = h.get("x-forwarded-proto") ?? (host.includes("localhost") ? "http" : "https")
  // Placeholder {CHECKOUT_SESSION_ID} conservé (withTenant n'encode que la valeur tenant).
  const returnUrl = `${proto}://${host}${withTenant("/cartes-cadeaux/merci?session_id={CHECKOUT_SESSION_ID}", tenant.slug)}`

  return startGiftCardPurchase({
    companyId: tenant.id,
    amountCents: input?.amountCents,
    buyerName: input?.buyerName,
    buyerEmail: input?.buyerEmail,
    recipientName: input?.recipientName,
    recipientEmail: input?.recipientEmail,
    message: input?.message,
    returnUrl,
  })
}
