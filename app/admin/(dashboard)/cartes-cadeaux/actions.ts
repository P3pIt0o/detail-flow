"use server"

/**
 * L74 — Actions admin des cartes cadeaux.
 * companyId : TOUJOURS issu de la session (requireCompanyMember / requireCompanyRole), jamais de l'entrée.
 * Écritures : OWNER / ADMIN. Lecture : tout membre. Un id de carte reçu du navigateur
 * n'agit que s'il appartient au tenant (requête bornée par companyId).
 */

import { revalidatePath } from "next/cache"
import { requireCompanyMember, requireCompanyRole } from "@/lib/admin"
import {
  GIFT_CUSTOM_MAX_CENTS,
  GIFT_CUSTOM_MIN_CENTS,
  cleanText,
  isValidEmail,
  sanitizeGiftCardSettings,
} from "@/lib/gift-cards/logic"
import {
  createManualCard,
  disableCard,
  getGiftCardSettings,
  listGiftCards,
  saveGiftCardSettings,
  type GiftCardRow,
} from "@/lib/gift-cards/queries"
import type { GiftCardSettings } from "@/lib/gift-cards/logic"
import { canOperateGiftCards } from "@/lib/gift-cards/checkout"

const WRITE_ROLES = ["OWNER", "ADMIN"] as const

export type GiftAdminResult = { ok: true } | { ok: false; error: string }

export type GiftCardAdminRow = Omit<GiftCardRow, "createdAt" | "expiresAt" | "disabledAt"> & {
  createdAt: string
  expiresAt: string
  disabledAt: string | null
}

function revalidate() {
  revalidatePath("/admin/cartes-cadeaux")
}

export async function getGiftCardsAdminData(): Promise<{ settings: GiftCardSettings; cards: GiftCardAdminRow[] }> {
  const { tenant } = await requireCompanyMember()
  const [settings, cards] = await Promise.all([getGiftCardSettings(tenant.id), listGiftCards(tenant.id)])
  return {
    settings,
    cards: cards.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
      expiresAt: c.expiresAt.toISOString(),
      disabledAt: c.disabledAt ? c.disabledAt.toISOString() : null,
    })),
  }
}

export async function saveGiftCardSettingsAction(input: {
  enabled: boolean
  fixedAmountsCents: number[]
  allowCustom: boolean
}): Promise<GiftAdminResult> {
  const { tenant } = await requireCompanyRole([...WRITE_ROLES])
  const clean = sanitizeGiftCardSettings(input ?? {})
  if (!clean.ok) return clean
  await saveGiftCardSettings(tenant.id, clean.value)
  revalidate()
  return { ok: true }
}

export async function createManualGiftCardAction(input: {
  amountCents: number
  buyerName: string
  recipientName: string
  recipientEmail: string
  message: string
}): Promise<GiftAdminResult & { code?: string }> {
  const { tenant } = await requireCompanyRole([...WRITE_ROLES])
  // D1 — mêmes conditions que la vente en ligne et l'utilisation.
  if (!(await canOperateGiftCards(tenant.id))) {
    return { ok: false, error: "Activez les paiements en ligne (compte Stripe prêt à encaisser) pour créer une carte cadeau." }
  }
  const amount = input?.amountCents
  if (
    typeof amount !== "number" ||
    !Number.isInteger(amount) ||
    amount < GIFT_CUSTOM_MIN_CENTS ||
    amount > GIFT_CUSTOM_MAX_CENTS
  ) {
    return { ok: false, error: "Le montant doit être compris entre 20 € et 500 €." }
  }
  const email = typeof input.recipientEmail === "string" ? input.recipientEmail.trim() : ""
  if (email && !isValidEmail(email)) return { ok: false, error: "L'e-mail du bénéficiaire n'est pas valide." }
  const card = await createManualCard({
    companyId: tenant.id,
    amountCents: amount,
    currency: tenant.currency || "EUR",
    buyerName: cleanText(input.buyerName, 120) || null,
    recipientName: cleanText(input.recipientName, 120) || null,
    recipientEmail: email || null,
    message: cleanText(input.message, 500) || null,
  })
  revalidate()
  return { ok: true, code: card.code }
}

export async function disableGiftCardAction(cardId: number): Promise<GiftAdminResult> {
  const { tenant } = await requireCompanyRole([...WRITE_ROLES])
  if (!Number.isInteger(cardId) || cardId <= 0) return { ok: false, error: "Carte introuvable." }
  // Borné par companyId : la carte d'un autre pro n'est jamais modifiée.
  const done = await disableCard(tenant.id, cardId, "Désactivée par le professionnel")
  if (!done) return { ok: false, error: "Carte introuvable ou déjà désactivée." }
  revalidate()
  return { ok: true }
}
