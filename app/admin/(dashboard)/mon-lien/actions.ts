"use server"

import { revalidatePath } from "next/cache"
import { del } from "@vercel/blob"
import { eq } from "drizzle-orm"
import { requireCompanyMember, type MemberContext } from "@/lib/admin"
import { db } from "@/lib/db"
import { companies, services } from "@/lib/db/schema"
import {
  bookingLinkImagePrefix,
  parseBookingLinkSettings,
  readBookingLinkSettings,
  withBookingLinkSettings,
  type BookingLinkSettings,
} from "@/lib/booking-link/settings"

/**
 * L108 — Réglages du lien de réservation (`companies.siteContent.bookingLink`).
 *
 * ISOLATION : `companyId` vient UNIQUEMENT de `requireCompanyMember()`. Les IDs
 * de prestations reçus sont re-vérifiés comme appartenant au tenant ; les images
 * ne sont acceptées que sous `bookingLinkImagePrefix(companyId)` (par
 * `parseBookingLinkSettings`). Toute lecture/écriture filtre par `companyId`.
 */

export type BookingLinkActionResult = { ok: true } | { ok: false; error: string }

const FORBIDDEN: BookingLinkActionResult = {
  ok: false,
  error: "Seuls le responsable et les administrateurs peuvent modifier le lien de réservation.",
}

function canEdit(ctx: MemberContext): boolean {
  return ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN"
}

/**
 * Lecture verrouillée (`FOR UPDATE`) puis réécriture de `siteContent` dans une
 * transaction, comme les autres écrans qui le modifient : une sauvegarde
 * concurrente (carte digitale, lieu…) n'est jamais écrasée. Renvoie l'ancien
 * réglage, ou null si l'entreprise est introuvable.
 */
async function updateSettings(
  companyId: number,
  next: (current: BookingLinkSettings) => BookingLinkSettings,
): Promise<BookingLinkSettings | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ siteContent: companies.siteContent })
      .from(companies)
      .where(eq(companies.id, companyId))
      .limit(1)
      .for("update")
    if (!row) return null
    const current = readBookingLinkSettings(row.siteContent, companyId)
    await tx
      .update(companies)
      .set({ siteContent: withBookingLinkSettings(row.siteContent, next(current)) })
      .where(eq(companies.id, companyId))
    return current
  })
}

function revalidate(slug: string) {
  revalidatePath(`/r/${slug}`)
  revalidatePath("/admin/mon-lien")
}

/** Enregistre tous les réglages du lien (formulaire « Enregistrer »). */
export async function saveBookingLinkSettings(input: unknown): Promise<BookingLinkActionResult> {
  const ctx = await requireCompanyMember()
  if (!canEdit(ctx)) return FORBIDDEN
  const companyId = ctx.tenant.id
  try {
    const parsed = parseBookingLinkSettings(input, companyId)

    // Seules les prestations de CE tenant sont conservées (ordre, populaire, masquées).
    const owned = await db.select({ id: services.id }).from(services).where(eq(services.companyId, companyId))
    const ownedIds = new Set(owned.map((s) => s.id))
    const keep = (ids: number[]) => ids.filter((id) => ownedIds.has(id))
    const settings: BookingLinkSettings = {
      ...parsed,
      serviceOrder: keep(parsed.serviceOrder),
      popularServiceIds: keep(parsed.popularServiceIds),
      hiddenServiceIds: keep(parsed.hiddenServiceIds),
    }

    // Les images restent celles de la base (enregistrées à l'envoi) : un onglet
    // obsolète ne peut pas ré-enregistrer une image déjà supprimée.
    const previous = await updateSettings(companyId, (current) => ({
      ...settings,
      bannerUrl: current.bannerUrl,
      logoUrl: current.logoUrl,
    }))
    if (!previous) return { ok: false, error: "Entreprise introuvable." }
    revalidate(ctx.tenant.slug)
    return { ok: true }
  } catch {
    return { ok: false, error: "Erreur lors de l'enregistrement. Veuillez réessayer." }
  }
}

/**
 * Enregistre IMMÉDIATEMENT la bannière ou le logo (après téléversement ou
 * « Retirer »), pour que l'aperçu affiche l'image servie par la route publique.
 * L'ancien Blob est supprimé s'il est sous le préfixe du tenant courant.
 */
export async function saveBookingLinkImage(kind: unknown, value: unknown): Promise<BookingLinkActionResult> {
  const ctx = await requireCompanyMember()
  if (!canEdit(ctx)) return FORBIDDEN
  if (kind !== "banner" && kind !== "logo") return { ok: false, error: "Image inconnue." }
  const companyId = ctx.tenant.id
  const field = kind === "banner" ? "bannerUrl" : "logoUrl"
  try {
    const next = parseBookingLinkSettings({ [field]: value }, companyId)[field]
    if (value != null && value !== "" && next === null) {
      return { ok: false, error: "Image non autorisée." }
    }
    const previous = await updateSettings(companyId, (current) => ({ ...current, [field]: next }))
    if (!previous) return { ok: false, error: "Entreprise introuvable." }
    const old = previous[field]

    if (old && old !== next && old.startsWith(bookingLinkImagePrefix(companyId))) {
      await del(old).catch(() => {})
    }
    revalidate(ctx.tenant.slug)
    return { ok: true }
  } catch {
    return { ok: false, error: "Erreur lors de l'enregistrement de l'image. Veuillez réessayer." }
  }
}
