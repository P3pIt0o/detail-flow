"use server"

/**
 * ============================================================================
 *  ACTIONS FACTURATION (serveur) — multi-tenant
 * ============================================================================
 *  Cycle de vie : draft (brouillon éditable) → issued (émise, figée, numérotée)
 *  → paid (soldée). Toutes les actions exigent une session admin membre de
 *  l'entreprise courante. Chaque facture est strictement rattachée à un
 *  `companyId` : une facture d'une autre entreprise est invisible/inaccessible.
 *  Les montants sont snapshotés : modifier le catalogue ne change jamais une
 *  facture existante. La numérotation est propre à chaque entreprise.
 * ============================================================================
 */

import { revalidatePath } from "next/cache"
import { and, eq, gte, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  invoices,
  invoiceItems,
  invoicePayments,
  invoiceEvents,
  bookings,
  bookingItems,
  bookingItemOptions,
  companies as companiesTable,
  settings as settingsTable,
  clients,
} from "@/lib/db/schema"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { canSeeBooking } from "@/lib/team/staff"
import { isPaymentMethod } from "@/lib/visits/rules"
import { computeInvoice, type InvoiceLineKind } from "@/lib/invoice/calc"
import { getBookingGiftSummary } from "@/lib/gift-cards/queries"
import { invoiceGiftSettlementCents } from "@/lib/gift-cards/logic"
import { formatMoney } from "@/lib/format"
import { isTaxTreatment, normalizeTaxTreatment, resolveTaxCalculation, type TaxTreatment } from "@/lib/invoice/tax-treatment"
import { canCreateWithinLimit, LIMIT_REACHED_MESSAGE } from "@/lib/licensing/enforce"
import { getCountryProfile, resolveIssuerBillingSnapshot, resolveDraftCurrency } from "@/lib/billing/country-profiles"
import {
  CREDIT_NOTE_DOCUMENT_TYPE,
  CREDITABLE_INVOICE_STATUSES,
  canIssueCredit,
  clampCreditLineQuantity,
  clampCreditUnitPrice,
  creditNoteDiscountCents,
  isCreditNote,
  remainingLineQuantity,
  validateCreditReason,
  type CreditDiscountBasis,
} from "@/lib/invoice/credit"
import { getBookingLocationType, getLocationConfig } from "@/lib/booking/location"
import { formatWorkshopAddress } from "@/lib/booking/location-shared"
import {
  billingSetupInputFromSettings,
  draftBlockedMessage,
  issuanceBlockedMessage,
  missingInvoiceDraftItems,
  missingMandatoryBillingItems,
  printedLegalForm,
} from "@/lib/invoice/legal-mentions"
import { appendPaymentToJournal } from "@/lib/invoice/payment-journal"
import { swissQrUnavailableReason } from "@/lib/invoice/swiss-qr"

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string }

function revalidate() {
  revalidatePath("/admin", "layout")
}

async function logEvent(invoiceId: number, type: string, message?: string) {
  await db.insert(invoiceEvents).values({ invoiceId, type, message: message ?? null })
}

/**
 * Charge une facture en vérifiant qu'elle appartient bien à l'entreprise
 * courante. Renvoie `null` si absente OU appartenant à une autre entreprise
 * (erreur neutre — ne révèle pas l'existence inter-tenant).
 */
async function loadOwnedInvoice(invoiceId: number, companyId: number) {
  const [inv] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, companyId)))
    .limit(1)
  return inv ?? null
}

/**
 * L326 : éléments indispensables manquants pour émettre (nom + liste
 * « indispensable » de la checklist Facturation). Vide = émission possible.
 */
function issuanceMissingItems(
  s: (typeof settingsTable.$inferSelect) | null | undefined,
  companyCountry: string | null | undefined,
): string[] {
  const missing = s?.businessName?.trim() ? [] : ["le nom de l'entreprise"]
  return [...missing, ...missingMandatoryBillingItems(billingSetupInputFromSettings(s, companyCountry))]
}

/** L107 : mentions manquantes sur le brouillon de FACTURE lui-même. */
function draftMissingItems(
  inv: typeof invoices.$inferSelect,
  s: (typeof settingsTable.$inferSelect) | null | undefined,
  workshopAddress: string | null,
): string[] {
  const treatment = normalizeTaxTreatment(inv.taxTreatment)
  return missingInvoiceDraftItems({
    customerName: inv.customerName,
    // Brouillon créé avant L107 : l'adresse de l'atelier n'est pas celle du client.
    customerAddress: inv.customerAddress === workshopAddress ? null : inv.customerAddress,
    serviceDate: inv.serviceDate,
    vatApplied: resolveTaxCalculation({
      taxTreatment: treatment,
      legacyVatEnabled: inv.vatEnabled,
      vatRate: Number(inv.vatRate),
    }).vatEnabled,
    // Modèle historique (sans traitement) : la mention vient des paramètres.
    vatMention: treatment == null ? s?.vatExemptNote : inv.taxLegalMention,
  })
}

/** Adresse de l'atelier telle que recopiée sur une réservation, ou null. */
async function loadWorkshopAddress(companyId: number): Promise<string | null> {
  const config = await getLocationConfig(companyId)
  return config.workshopAddress.trim() ? formatWorkshopAddress(config) : null
}

async function loadIssuerContext(companyId: number) {
  const [[s], [company]] = await Promise.all([
    db.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1),
    db.select({ country: companiesTable.country }).from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1),
  ])
  return { s, country: company?.country ?? null }
}

/* -------------------------------------------------------------------------- */
/*  Recalcul + persistance des totaux                                         */
/* -------------------------------------------------------------------------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * L107 : relit la facture du tenant en la verrouillant jusqu'à la fin de la
 * transaction. Tout contrôle de statut qui précède une écriture passe par ici.
 */
async function lockOwnedInvoice(tx: Tx, invoiceId: number, companyId: number) {
  const [inv] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, companyId)))
    .limit(1)
    .for("update")
  return inv ?? null
}

/** Recalcule les totaux d'une facture depuis ses lignes + paiements + acompte. */
async function recalcInvoice(invoiceId: number, executor: Tx | typeof db = db) {
  const [inv] = await executor.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1)
  if (!inv) return
  const lines = await executor.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId))
  const paidAgg = await executor
    .select({ total: sql<number>`coalesce(sum(${invoicePayments.amountCents}), 0)` })
    .from(invoicePayments)
    .where(eq(invoicePayments.invoiceId, invoiceId))
  const paidCents = Number(paidAgg[0]?.total ?? 0)

  // Le traitement fiscal (snapshoté) pilote vatEnabled/vatRate AVANT le calcul
  // mécanique. computeInvoice reste une fonction mathématique pure (aucune
  // notion de traitement fiscal). Legacy (null) => comportement historique.
  const effectiveTax = resolveTaxCalculation({
    taxTreatment: normalizeTaxTreatment(inv.taxTreatment),
    legacyVatEnabled: inv.vatEnabled,
    vatRate: Number(inv.vatRate),
  })

  const result = computeInvoice({
    lines: lines.map((l) => ({
      kind: l.kind as InvoiceLineKind,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
    })),
    discountCents: inv.discountCents,
    vatEnabled: effectiveTax.vatEnabled,
    vatRate: effectiveTax.vatRate,
    depositCents: inv.depositCents,
    paidCents,
  })

  await executor
    .update(invoices)
    .set({
      itemsTotalCents: result.itemsTotalCents,
      netCents: result.netCents,
      vatCents: result.vatCents,
      totalCents: result.totalCents,
      paidCents: result.paidCents,
      balanceCents: result.balanceCents,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))

  return result
}

/**
 * L107 : adresse du CLIENT pour la facture. Pour un rendez-vous à l'atelier,
 * `booking.address` est celle de l'atelier : on reprend alors la fiche client du
 * même tenant (même e-mail, une seule adresse connue), sinon rien.
 */
async function bookingCustomerAddress(
  booking: typeof bookings.$inferSelect,
  companyId: number,
): Promise<string | null> {
  // Lieu non enregistré (ancienne réservation) : comparaison avec l'adresse de l'atelier.
  const atWorkshop =
    (await getBookingLocationType(booking.id)) === "workshop" ||
    booking.address === (await loadWorkshopAddress(companyId))
  if (!atWorkshop) return booking.address
  const email = booking.customerEmail?.trim().toLowerCase()
  if (!email) return null
  const rows = await db
    .select({ address: clients.address })
    .from(clients)
    .where(and(eq(clients.companyId, companyId), sql`lower(${clients.email}) = ${email}`))
  const addresses = [...new Set(rows.map((r) => r.address?.trim()).filter(Boolean))]
  return addresses.length === 1 ? (addresses[0] as string) : null
}

/* -------------------------------------------------------------------------- */
/*  Création d'une facture depuis une réservation terminée                    */
/* -------------------------------------------------------------------------- */

export async function createInvoiceFromBooking(
  bookingId: number,
): Promise<ActionResult<{ invoiceId: number; existed: boolean }>> {
  const member = await requireCompanyMember(ALL_ROLES)
  const companyId = member.tenant.id
  // L94 — Collaborateur : facture de SES rendez-vous seulement (fin de visite).
  if (!(await canSeeBooking(companyId, member, bookingId))) return { ok: false, error: "Réservation introuvable." }

  // Réservation : doit appartenir à l'entreprise courante.
  const [booking] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  if (!booking) return { ok: false, error: "Réservation introuvable." }
  if (booking.status !== "completed") {
    return { ok: false, error: "La facture ne peut être générée que pour une réservation terminée." }
  }

  // Facture déjà existante pour cette réservation ? (idempotent, scopé entreprise)
  const existing = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.bookingId, bookingId), eq(invoices.companyId, companyId)))
    .limit(1)
  if (existing.length) {
    return { ok: true, data: { invoiceId: existing[0].id, existed: true } }
  }

  // Limite de licence (maxInvoicesPerMonth) — compte les factures du MOIS COURANT
  // pour l'entreprise courante (scope companyId serveur). Bloque uniquement la
  // création d'une NOUVELLE facture ; ne concerne jamais une réservation ni une
  // facture déjà créée (retour idempotent ci-dessus). LEGACY => null => illimité.
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const [monthAgg] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.companyId, companyId),
        // Les avoirs ne consomment JAMAIS le quota mensuel de factures.
        eq(invoices.documentType, "invoice"),
        gte(invoices.createdAt, monthStart),
      ),
    )
  const monthCount = Number(monthAgg?.count ?? 0)
  const allowed = await canCreateWithinLimit(companyId, "maxInvoicesPerMonth", monthCount)
  if (!allowed) {
    return {
      ok: false,
      error:
        "Vous avez atteint les 10 factures mensuelles incluses dans Essentiel. Passez à DetailFlow pour créer des factures sans limite.",
    }
  }

  const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, bookingId))
  const itemIds = items.map((i) => i.id)
  const opts = itemIds.length
    ? await db.select().from(bookingItemOptions).where(inArray(bookingItemOptions.bookingItemId, itemIds))
    : []

  const [settings] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.companyId, companyId))
    .limit(1)
  const vatEnabled = settings?.vatEnabled ?? false
  const vatRate = settings?.vatRate ?? "0"
  // Devise figée dès le brouillon (réutilise `settings` déjà chargé, aucune
  // requête supplémentaire) : évite tout écart devise aperçu DRAFT vs ISSUED.
  const draftCurrency = resolveDraftCurrency(settings?.billingProfileConfirmedAt != null, settings?.defaultCurrency)

  // Véhicule (snapshot niveau facture) : repris de la 1re ligne.
  const firstItem = items[0]

  // Construction des lignes snapshotées.
  const lines: {
    kind: InvoiceLineKind
    label: string
    description: string | null
    quantity: number
    unitPriceCents: number
    sortOrder: number
  }[] = []
  let sort = 0
  for (const it of items) {
    const vehicleDesc = [it.vehicleTypeName, it.vehicleBrand, it.vehicleModel]
      .filter(Boolean)
      .join(" · ")
    lines.push({
      kind: "service",
      label: it.serviceName,
      description: vehicleDesc || null,
      quantity: 1,
      unitPriceCents: it.priceCents,
      sortOrder: sort++,
    })
    for (const o of opts.filter((o) => o.bookingItemId === it.id)) {
      lines.push({
        kind: "option",
        label: o.optionName,
        description: `Option — ${it.serviceName}`,
        quantity: 1,
        unitPriceCents: o.priceCents,
        sortOrder: sort++,
      })
    }
  }
  if (booking.travelFeeCents > 0) {
    lines.push({
      kind: "travel",
      label: "Frais de déplacement",
      description: `${Number(booking.billedDistanceKm)} km`,
      quantity: 1,
      unitPriceCents: booking.travelFeeCents,
      sortOrder: sort++,
    })
  }

  // Remise réelle de la réservation (code promo et offres automatiques, L20) :
  // la facture reflète exactement le montant réservé. Bornée aux prestations et
  // options (le déplacement n'est jamais remisé). TVA calculée après remise.
  const discountableCents = lines.filter((l) => l.kind !== "travel").reduce((s, l) => s + l.quantity * l.unitPriceCents, 0)
  const bookingDiscountCents = Math.max(0, Math.min(Math.trunc(Number(booking.discountCents) || 0), discountableCents))

  const totals = computeInvoice({
    lines: lines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPriceCents: l.unitPriceCents })),
    discountCents: bookingDiscountCents,
    vatEnabled,
    vatRate: Number(vatRate),
    depositCents: booking.depositCents,
    paidCents: 0,
  })

  const customerAddress = await bookingCustomerAddress(booking, companyId)

  const invoiceId = await db.transaction(async (tx) => {
    const [inv] = await tx
      .insert(invoices)
      .values({
        companyId,
        bookingId,
        status: "draft",
        customerName: booking.customerName,
        customerEmail: booking.customerEmail,
        customerPhone: booking.customerPhone,
        customerAddress,
        vehicleTypeName: firstItem?.vehicleTypeName ?? null,
        vehicleBrand: firstItem?.vehicleBrand ?? null,
        vehicleModel: firstItem?.vehicleModel ?? null,
        vehiclePlate: firstItem?.vehiclePlate ?? null,
        serviceDate: booking.date,
        itemsTotalCents: totals.itemsTotalCents,
        discountCents: totals.discountCents,
        netCents: totals.netCents,
        vatEnabled,
        vatRate: String(vatRate),
        vatCents: totals.vatCents,
        totalCents: totals.totalCents,
        depositCents: booking.depositCents,
        paidCents: 0,
        balanceCents: totals.balanceCents,
        currencyCode: draftCurrency,
      })
      .returning({ id: invoices.id })

    if (lines.length) {
      await tx.insert(invoiceItems).values(lines.map((l) => ({ ...l, invoiceId: inv.id })))
    }
    return inv.id
  })

  // L74 — part réglée par carte cadeau AU-DELÀ de l'acompte déjà déduit (jamais deux fois).
  // Le brouillon existe déjà ici : une erreur de lecture des cartes ne doit pas le rendre
  // « créé mais en échec ». Elle est tracée sur la facture pour vérification manuelle.
  let giftWarning: string | null = null
  try {
    const giftSettlementCents = invoiceGiftSettlementCents({
      giftCents: (await getBookingGiftSummary(companyId, bookingId)).cents,
      depositCents: booking.depositCents,
      totalCents: totals.totalCents,
    })
    if (giftSettlementCents > 0) {
      await db.insert(invoicePayments).values({
        invoiceId,
        amountCents: giftSettlementCents,
        method: "Carte cadeau",
        paidAt: new Date().toISOString().slice(0, 10),
        note: "Réglé par carte cadeau",
      })
      await recalcInvoice(invoiceId)
    }
  } catch (e) {
    console.error("[invoice] part carte cadeau non reprise", { companyId, bookingId, invoiceId, error: e })
    giftWarning = "Part réglée par carte cadeau non reprise automatiquement : vérifiez les règlements."
  }

  await logEvent(invoiceId, "created", `Brouillon généré depuis la réservation ${booking.reference}.`)
  if (giftWarning) await logEvent(invoiceId, "gift_card_warning", giftWarning)
  revalidate()
  return { ok: true, data: { invoiceId, existed: false } }
}

/* -------------------------------------------------------------------------- */
/*  Enregistrement du brouillon (lignes + champs éditables)                   */
/* -------------------------------------------------------------------------- */

export interface SaveDraftInput {
  invoiceId: number
  discountCents: number
  vatEnabled: boolean
  vatRate: number
  // Traitement fiscal explicite (LOT 2B.4). Le serveur reste source de vérité.
  taxTreatment?: string | null
  taxLegalMention?: string | null
  customerName: string
  customerEmail: string | null
  customerPhone: string | null
  customerAddress: string | null
  // Identité client B2C/B2B (facultative). Le PAYS DU CLIENT pilote la validation.
  customerType?: string | null
  customerCountry?: string | null
  customerLegalRegistrationNumber?: string | null
  customerVatNumber?: string | null
  vehicleTypeName: string | null
  vehicleBrand: string | null
  vehicleModel: string | null
  vehiclePlate: string | null
  serviceDate: string | null
  dueDate: string | null
  customerComment: string | null
  internalNote: string | null
  lines: {
    kind: InvoiceLineKind
    label: string
    description: string | null
    quantity: number
    unitPriceCents: number
    // Avoirs uniquement : rattachement à la ligne de la facture d'origine.
    // Ignoré pour les factures classiques. Requis pour chaque ligne d'avoir.
    originalInvoiceItemId?: number | null
  }[]
}

/** Base du calcul de remise : facture d'origine + avoirs ÉMIS (hors `excludeId`). */
async function creditDiscountBasis(
  executor: Tx | typeof db,
  companyId: number,
  original: { id: number; discountCents: number },
  excludeId: number | null,
): Promise<CreditDiscountBasis> {
  const originalLines = await executor.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, original.id))
  const creditsOfOriginal = and(
    eq(invoices.companyId, companyId),
    eq(invoices.documentType, CREDIT_NOTE_DOCUMENT_TYPE),
    eq(invoices.originalInvoiceId, original.id),
  )
  const headers = await executor
    .select({ id: invoices.id, status: invoices.status, discountCents: invoices.discountCents })
    .from(invoices)
    .where(creditsOfOriginal)
  const items = await executor
    .select({
      cnId: invoices.id,
      status: invoices.status,
      kind: invoiceItems.kind,
      quantity: invoiceItems.quantity,
      unitPriceCents: invoiceItems.unitPriceCents,
    })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
    .where(creditsOfOriginal)
  const issued = (id: number, status: string) => id !== excludeId && status !== "draft" && status !== "cancelled"
  return {
    originalDiscountCents: original.discountCents,
    originalLines: originalLines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPriceCents: l.unitPriceCents })),
    issuedLines: items
      .filter((r) => issued(r.cnId, r.status))
      .map((r) => ({ kind: r.kind, quantity: r.quantity, unitPriceCents: r.unitPriceCents })),
    issuedDiscountCents: headers
      .filter((r) => issued(r.id, r.status))
      .reduce((sum, r) => sum + (r.discountCents || 0), 0),
  }
}

/**
 * Enregistre les lignes d'un BROUILLON d'avoir. Contrairement à une facture,
 * l'entête d'un avoir est FIGÉE (devise, traitement TVA, mention fiscale, remise,
 * snapshots vendeur/client repris de la facture d'origine) : seules les lignes
 * sont ajustables. Le serveur ignore tout champ d'entête envoyé par le client et
 * plafonne chaque ligne à la quantité/au prix encore créditables de la ligne
 * d'origine (cumul de tous les avoirs pris en compte).
 */
async function saveCreditNoteDraftLines(
  cn: typeof invoices.$inferSelect,
  input: SaveDraftInput,
  companyId: number,
): Promise<ActionResult> {
  if (cn.originalInvoiceId == null) {
    return { ok: false, error: "Avoir non rattaché à une facture." }
  }
  const original = await loadOwnedInvoice(cn.originalInvoiceId, companyId)
  if (!original) return { ok: false, error: "Facture d'origine introuvable." }

  const originalItems = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, original.id))
  const origById = new Map(originalItems.map((o) => [o.id, o]))

  // Quantité DÉJÀ créditée par ligne d'origine (avoirs émis/payés, hors CET
  // avoir et hors brouillons/annulés), scopée entreprise.
  const siblings = await db
    .select({
      cnId: invoices.id,
      status: invoices.status,
      itemOriginalId: invoiceItems.originalInvoiceItemId,
      quantity: invoiceItems.quantity,
    })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
    .where(
      and(
        eq(invoices.companyId, companyId),
        eq(invoices.documentType, CREDIT_NOTE_DOCUMENT_TYPE),
        eq(invoices.originalInvoiceId, original.id),
      ),
    )
  const creditedByLine = new Map<number, number>()
  for (const r of siblings) {
    if (r.cnId === cn.id) continue
    if (r.status === "draft" || r.status === "cancelled") continue
    if (r.itemOriginalId == null) continue
    creditedByLine.set(r.itemOriginalId, (creditedByLine.get(r.itemOriginalId) ?? 0) + Math.max(0, r.quantity))
  }

  // Lignes validées + plafonnées. label/kind/description proviennent TOUJOURS de
  // la ligne d'origine (non falsifiables) ; seuls quantité et prix unitaire sont
  // ajustables, et bornés. Agrégation intra-payload pour empêcher tout
  // contournement via plusieurs lignes visant la même ligne d'origine.
  const intraUsed = new Map<number, number>()
  const cleaned: {
    invoiceId: number
    kind: InvoiceLineKind
    label: string
    description: string | null
    quantity: number
    unitPriceCents: number
    sortOrder: number
    originalInvoiceItemId: number
  }[] = []
  let sort = 0
  for (const l of input.lines) {
    const originalItemId = l.originalInvoiceItemId ?? null
    if (originalItemId == null || !origById.has(originalItemId)) {
      return { ok: false, error: "Un avoir ne peut créditer que des lignes de la facture d'origine." }
    }
    const orig = origById.get(originalItemId)!
    const alreadyCredited = (creditedByLine.get(originalItemId) ?? 0) + (intraUsed.get(originalItemId) ?? 0)
    const qty = clampCreditLineQuantity(l.quantity, orig.quantity, alreadyCredited)
    if (qty <= 0) continue
    const unitPriceCents = clampCreditUnitPrice(l.unitPriceCents, orig.unitPriceCents)
    intraUsed.set(originalItemId, (intraUsed.get(originalItemId) ?? 0) + qty)
    cleaned.push({
      invoiceId: cn.id,
      kind: orig.kind as InvoiceLineKind,
      label: orig.label,
      description: orig.description,
      quantity: qty,
      unitPriceCents,
      sortOrder: sort++,
      originalInvoiceItemId: originalItemId,
    })
  }

  const saved = await db.transaction(async (tx) => {
    const locked = await lockOwnedInvoice(tx, cn.id, companyId)
    if (locked?.status !== "draft") return false
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, cn.id))
    if (cleaned.length) await tx.insert(invoiceItems).values(cleaned)
    // Entête figée (devise/TVA/client) : seule la remise suit les lignes créditées.
    const discountCents = creditNoteDiscountCents(await creditDiscountBasis(tx, companyId, original, cn.id), cleaned)
    await tx
      .update(invoices)
      .set({ discountCents, updatedAt: new Date() })
      .where(and(eq(invoices.id, cn.id), eq(invoices.companyId, companyId)))
    await recalcInvoice(cn.id, tx)
    return true
  })
  if (!saved) return { ok: false, error: "Seul un brouillon peut être modifié." }

  revalidate()
  return { ok: true }
}

export async function saveInvoiceDraft(input: SaveDraftInput): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()

  const inv = await loadOwnedInvoice(input.invoiceId, tenant.id)
  if (!inv) return { ok: false, error: "Facture introuvable." }
  if (inv.status !== "draft") {
    return { ok: false, error: "Seul un brouillon peut être modifié." }
  }
  // Avoir : chemin dédié (entête figée, seules les lignes sont ajustables).
  if (isCreditNote(inv.documentType)) {
    return await saveCreditNoteDraftLines(inv, input, tenant.id)
  }
  if (!input.customerName.trim()) {
    return { ok: false, error: "Le nom du client est obligatoire." }
  }

  // Traitement fiscal explicite (LOT 2B.4). Le serveur normalise et reste source
  // de vérité, même si le front envoie une combinaison incohérente. Aucune
  // inférence depuis le pays / le type de client / le numéro de TVA.
  const rawTaxTreatment = input.taxTreatment?.trim().toUpperCase() || null
  let taxTreatment: TaxTreatment | null = null
  if (rawTaxTreatment) {
    if (!isTaxTreatment(rawTaxTreatment)) {
      return { ok: false, error: "Traitement TVA invalide." }
    }
    taxTreatment = rawTaxTreatment
  }
  // Mention fiscale : conservée UNIQUEMENT pour les traitements sans TVA. Jamais
  // pour STANDARD ni pour le legacy (null). Aucune mention injectée par défaut.
  const taxLegalMention =
    taxTreatment && taxTreatment !== "STANDARD" ? input.taxLegalMention?.trim() || null : null
  // Résolution mécanique de vatEnabled/vatRate depuis le traitement.
  const effectiveTax = resolveTaxCalculation({
    taxTreatment,
    legacyVatEnabled: input.vatEnabled,
    vatRate: input.vatRate,
  })

  // Identité client B2C/B2B : normalisation via le PAYS DU CLIENT (jamais le
  // vendeur). Le brouillon devient la source de vérité pour CETTE facture.
  const rawCustType = (input.customerType ?? "").trim()
  const customerType = rawCustType === "individual" || rawCustType === "business" ? rawCustType : null
  const rawCustCountry = (input.customerCountry ?? "").trim().toUpperCase()
  const customerCountry = rawCustCountry === "OTHER" ? "OTHER" : rawCustCountry || null
  let customerLegalNumber: string | null = (input.customerLegalRegistrationNumber ?? "").trim() || null
  let customerLegalScheme: string | null = null
  let customerVatNumber: string | null = (input.customerVatNumber ?? "").trim() || null
  if (customerType === "business") {
    // Un client ENTREPRISE exige un pays explicite : jamais de FR implicite.
    if (!customerCountry) {
      return { ok: false, error: "Choisissez le pays de l'entreprise cliente." }
    }
    const custProfile = getCountryProfile(customerCountry)
    const legal = custProfile.validateLegalId(customerLegalNumber)
    if (!legal.valid) return { ok: false, error: `${custProfile.customerLegalIdLabel} : ${legal.message ?? "format invalide."}` }
    const vat = custProfile.validateVatNumber(customerVatNumber)
    if (!vat.valid) return { ok: false, error: `${custProfile.vatNumberLabel} : ${vat.message ?? "format invalide."}` }
    customerLegalNumber = legal.normalized || null
    customerLegalScheme = customerLegalNumber ? (legal.scheme ?? custProfile.legalIdScheme) : null
    customerVatNumber = vat.normalized || null
  } else {
    // SEUL un client ENTREPRISE peut porter une identité professionnelle.
    // Particulier OU type inconnu/legacy => on n'enregistre JAMAIS d'identifiant
    // légal ni de TVA (évite qu'un client repassé "particulier" garde des
    // identifiants pro cachés). Aucune identité B2B inventée pour un type null.
    customerLegalNumber = null
    customerLegalScheme = null
    customerVatNumber = null
  }

  const saved = await db.transaction(async (tx) => {
    const locked = await lockOwnedInvoice(tx, input.invoiceId, tenant.id)
    if (locked?.status !== "draft") return false
    await tx
      .update(invoices)
      .set({
        discountCents: Math.max(0, Math.round(input.discountCents)),
        vatEnabled: effectiveTax.vatEnabled,
        vatRate: String(effectiveTax.vatRate),
        taxTreatment,
        taxLegalMention,
        customerName: input.customerName.trim(),
        customerEmail: input.customerEmail?.trim() || null,
        customerPhone: input.customerPhone?.trim() || null,
        customerAddress: input.customerAddress?.trim() || null,
        // Snapshot client posé dès le brouillon (source de vérité de la facture).
        customerType,
        customerCountry,
        customerLegalRegistrationNumber: customerLegalNumber,
        customerLegalRegistrationScheme: customerLegalScheme,
        customerVatNumber,
        vehicleTypeName: input.vehicleTypeName?.trim() || null,
        vehicleBrand: input.vehicleBrand?.trim() || null,
        vehicleModel: input.vehicleModel?.trim() || null,
        vehiclePlate: input.vehiclePlate?.trim() || null,
        serviceDate: input.serviceDate || null,
        dueDate: input.dueDate || null,
        customerComment: input.customerComment?.trim() || null,
        internalNote: input.internalNote?.trim() || null,
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.id, input.invoiceId), eq(invoices.companyId, tenant.id)))

    // On remplace toutes les lignes (approche simple et fiable).
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, input.invoiceId))
    const cleaned = input.lines
      .filter((l) => l.label.trim().length > 0)
      .map((l, i) => ({
        invoiceId: input.invoiceId,
        kind: l.kind,
        label: l.label.trim(),
        description: l.description?.trim() || null,
        quantity: Math.max(1, Math.round(l.quantity)),
        unitPriceCents: Math.round(l.unitPriceCents),
        sortOrder: i,
      }))
    if (cleaned.length) await tx.insert(invoiceItems).values(cleaned)
    await recalcInvoice(input.invoiceId, tx)
    return true
  })
  if (!saved) return { ok: false, error: "Seul un brouillon peut être modifié." }

  revalidate()
  return { ok: true }
}

/* -------------------------------------------------------------------------- */
/*  Émission (validation définitive) : numérotation + gel                     */
/* -------------------------------------------------------------------------- */

export async function issueInvoice(invoiceId: number): Promise<ActionResult<{ number: string }>> {
  const member = await requireCompanyMember(ALL_ROLES)
  const companyId = member.tenant.id
  // L94 — Collaborateur : seulement la facture d'un de SES rendez-vous ; jamais une facture libre.
  if (member.role === "EMPLOYEE" && !member.isSuperAdmin) {
    const [own] = await db
      .select({ bookingId: invoices.bookingId })
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, companyId)))
      .limit(1)
    if (own?.bookingId == null || !(await canSeeBooking(companyId, member, own.bookingId))) {
      return { ok: false, error: "Facture introuvable." }
    }
  }

  const [company] = await db
    .select({ country: companiesTable.country })
    .from(companiesTable)
    .where(eq(companiesTable.id, companyId))
    .limit(1)

  const year = new Date().getFullYear()
  const workshopAddress = await loadWorkshopAddress(companyId)

  const result = await db.transaction(async (tx) => {
    // L107 : brouillon relu SOUS VERROU. Deux émissions simultanées du même
    // brouillon sont sérialisées, la seconde ne consomme aucun numéro.
    const inv = await lockOwnedInvoice(tx, invoiceId, companyId)
    if (!inv) return { ok: false, error: "Facture introuvable." } as const
    // Un avoir n'est JAMAIS émis par ce chemin : il possède sa propre numérotation
    // (AVO-...) et ses propres garde-fous (voir issueCreditNote).
    if (isCreditNote(inv.documentType)) {
      return { ok: false, error: "Ce document est un avoir : utilisez « Émettre l'avoir »." } as const
    }
    if (inv.status !== "draft") return { ok: false, error: "Cette facture est déjà émise." } as const

    const itemsCount = await tx
      .select({ n: sql<number>`count(*)` })
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, invoiceId))
    if (Number(itemsCount[0]?.n ?? 0) === 0) {
      return { ok: false, error: "Ajoutez au moins une ligne avant d'émettre la facture." } as const
    }

    // Traitement fiscal snapshoté sur le brouillon.
    const draftTaxTreatment = normalizeTaxTreatment(inv.taxTreatment)

    // Compteur PROPRE à l'entreprise (numérotation isolée par tenant).
    // `FOR UPDATE` verrouille la ligne settings de CETTE entreprise pendant
    // toute la transaction : deux émissions concurrentes sont sérialisées et
    // ne peuvent donc pas obtenir le même numéro. Une autre entreprise
    // verrouille une autre ligne → aucun blocage inter-tenant. Format et
    // logique de numérotation inchangés.
    const [s] = await tx
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.companyId, companyId))
      .limit(1)
      .for("update")
    // Aucune facture émise sans ses mentions obligatoires : profil vendeur puis
    // mentions du brouillon. Le brouillon est conservé tel quel.
    const missing = issuanceMissingItems(s, company?.country)
    if (missing.length) return { ok: false, error: issuanceBlockedMessage(missing) } as const
    const missingDraft = draftMissingItems(inv, s, workshopAddress)
    if (missingDraft.length) return { ok: false, error: draftBlockedMessage(missingDraft) } as const

    // Snapshot légal vendeur figé à l'émission (logique pure/testée) : confirmé
    // requis + fallback invoiceSiret réservé au FR confirmé + devise sûre.
    const {
      issuerCountry,
      issuerLegalRegistrationNumber: issuerLegalNumber,
      issuerLegalRegistrationScheme: issuerLegalScheme,
      issuerVatNumber: issuerVatSnapshot,
      currencyCode,
    } = resolveIssuerBillingSnapshot({
      confirmed: s?.billingProfileConfirmedAt != null,
      companyCountry: company?.country,
      legalRegistrationNumber: s?.legalRegistrationNumber,
      legalRegistrationScheme: s?.legalRegistrationScheme,
      invoiceSiret: s?.invoiceSiret,
      vatNumber: s?.vatNumber,
      sellerDefaultCurrency: s?.defaultCurrency,
      invoiceCurrency: inv.currencyCode,
    })

    const prefix = s?.invoicePrefix || "FAC"
    // Réinitialisation du compteur au changement d'année.
    const currentYear = s?.invoiceCounterYear ?? 0
    const nextCounter = currentYear === year ? (s?.invoiceCounter ?? 0) + 1 : 1
    const dueDays = s?.invoiceDueDays ?? 30

    await tx
      .update(settingsTable)
      .set({ invoiceCounter: nextCounter, invoiceCounterYear: year, updatedAt: new Date() })
      .where(eq(settingsTable.companyId, companyId))

    const num = `${prefix}-${year}-${String(nextCounter).padStart(4, "0")}`

    const issueDate = new Date().toISOString().slice(0, 10)
    const due = new Date()
    due.setDate(due.getDate() + dueDays)
    const dueDate = due.toISOString().slice(0, 10)

    // Snapshot émetteur : la facture ne bougera plus si les paramètres changent.
    await tx
      .update(invoices)
      .set({
        number: num,
        status: "issued",
        issueDate,
        dueDate: inv.dueDate ?? dueDate,
        issuerName: s?.businessName ?? null,
        issuerEmail: s?.businessEmail ?? null,
        issuerPhone: s?.businessPhone ?? null,
        issuerAddress: s?.invoiceCompanyAddress ?? s?.businessAddress ?? null,
        issuerSiret: s?.invoiceSiret ?? null,
        issuerIban: s?.invoiceIban ?? null,
        issuerBic: s?.invoiceBic ?? null,
        // Snapshot multi-pays figé (indépendant des paramètres actuels ensuite).
        issuerCountry,
        issuerLegalRegistrationNumber: issuerLegalNumber,
        issuerLegalRegistrationScheme: issuerLegalScheme,
        issuerVatNumber: issuerVatSnapshot,
        issuerLegalForm: printedLegalForm(s?.legalForm, issuerCountry ?? company?.country),
        currencyCode,
        issuerLogoPathname: s?.invoiceLogoPathname ?? null,
        // Fallback historique : le texte d'exonération des settings n'est copié
        // QUE pour les factures legacy (taxTreatment null) sans TVA. Avec le
        // nouveau modèle (taxTreatment non-null), la mention vient exclusivement
        // de taxLegalMention (déjà figée sur le brouillon) : on n'injecte JAMAIS
        // l'ancien texte FR sur une facture EXEMPT/REVERSE_CHARGE/OUT_OF_SCOPE.
        vatExemptNote: draftTaxTreatment == null && !inv.vatEnabled ? (s?.vatExemptNote ?? null) : null,
        footerNote: s?.invoiceFooterNote ?? null,
        legalMentions: s?.invoiceLegalMentions ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, companyId)))

    return { ok: true, number: num } as const
  })
  if (!result.ok) return { ok: false, error: result.error }

  await logEvent(invoiceId, "issued", `Facture émise sous le numéro ${result.number}.`)
  revalidate()
  return { ok: true, data: { number: result.number } }
}

/**
 * L326 : ce qui empêcherait l'émission (bloquant) et l'avertissement QR-facture
 * (non bloquant), affichés dès l'ouverture du brouillon. Lecture seule.
 */
export async function getInvoiceIssueReadiness(
  invoiceId: number,
): Promise<{ blockedMessage: string | null; qrWarning: string | null; creditBasis?: CreditDiscountBasis }> {
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id
  const inv = await loadOwnedInvoice(invoiceId, companyId)
  if (!inv || inv.status !== "draft") return { blockedMessage: null, qrWarning: null }
  const credit = isCreditNote(inv.documentType)
  // L'écran d'un avoir calcule la même remise que l'émission.
  const original =
    credit && inv.originalInvoiceId != null ? await loadOwnedInvoice(inv.originalInvoiceId, companyId) : null
  const creditBasis = original ? await creditDiscountBasis(db, companyId, original, inv.id) : undefined
  const { s, country } = await loadIssuerContext(companyId)
  const missing = issuanceMissingItems(s, country)
  const missingDraft = credit ? [] : draftMissingItems(inv, s, await loadWorkshopAddress(companyId))
  return {
    creditBasis,
    blockedMessage: missing.length
      ? issuanceBlockedMessage(missing, credit ? "avoir" : "facture")
      : missingDraft.length
        ? draftBlockedMessage(missingDraft)
        : null,
    qrWarning: credit
      ? null
      : swissQrUnavailableReason({
          issuerCountry: country,
          issuerIban: s?.invoiceIban ?? null,
          issuerAddress: s?.invoiceCompanyAddress ?? s?.businessAddress ?? null,
        }),
  }
}

/* -------------------------------------------------------------------------- */
/*  Paiements                                                                 */
/* -------------------------------------------------------------------------- */

export async function addInvoicePayment(input: {
  invoiceId: number
  amountCents: number
  method: string
  paidAt: string
  note?: string | null
}): Promise<ActionResult> {
  const member = await requireCompanyMember(ALL_ROLES)
  const { tenant } = member

  const inv = await loadOwnedInvoice(input.invoiceId, tenant.id)
  if (!inv) return { ok: false, error: "Facture introuvable." }
  // L94 : un Collaborateur n'encaisse que la facture d'un rendez-vous, et en mode équipe du sien.
  const employee = member.role === "EMPLOYEE" && !member.isSuperAdmin
  if (employee && (inv.bookingId == null || !(await canSeeBooking(tenant.id, member, inv.bookingId)))) {
    return { ok: false, error: "Facture introuvable." }
  }
  // Un avoir ne se paie pas : il rembourse/annule un montant, il ne reçoit
  // jamais de règlement. Blocage serveur (l'UI masque aussi le paiement).
  if (isCreditNote(inv.documentType)) {
    return { ok: false, error: "Un avoir ne peut pas recevoir de paiement." }
  }
  if (inv.status === "draft") return { ok: false, error: "Émettez la facture avant d'enregistrer un paiement." }
  if (inv.status === "cancelled") return { ok: false, error: "Facture annulée." }
  const amountCents = Math.round(input.amountCents)
  if (!(amountCents > 0)) return { ok: false, error: "Le montant doit être positif." }
  if (employee) {
    if (!isPaymentMethod(input.method)) return { ok: false, error: "Moyen de paiement invalide." }
    const day = new Date(`${input.paidAt}T00:00:00Z`)
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== input.paidAt) {
      return { ok: false, error: "Date de paiement invalide." }
    }
  }

  // L107 : paiement, écriture du journal et solde dans UNE transaction.
  const settled = await db.transaction(async (tx) => {
    const locked = await lockOwnedInvoice(tx, input.invoiceId, tenant.id)
    if (!locked || locked.status === "draft" || locked.status === "cancelled") return null
    // Plafond lu sous verrou : deux encaissements simultanés ne dépassent jamais le solde.
    if (employee && amountCents > locked.balanceCents) return "over_balance" as const
    const [payment] = await tx
      .insert(invoicePayments)
      .values({
        invoiceId: input.invoiceId,
        amountCents,
        method: input.method,
        paidAt: input.paidAt,
        note: input.note?.trim() || null,
      })
      .returning({ id: invoicePayments.id })
    await appendPaymentToJournal(tx, {
      companyId: tenant.id,
      paymentId: payment.id,
      invoiceId: locked.id,
      invoiceNumber: locked.number,
      amountCents,
      currencyCode: locked.currencyCode,
      method: input.method,
      paidAt: input.paidAt,
    })
    const result = await recalcInvoice(input.invoiceId, tx)
    // Passage automatique en "payée" si soldée.
    if (result?.balanceCents !== 0) return false
    await tx
      .update(invoices)
      .set({ status: "paid", updatedAt: new Date() })
      .where(and(eq(invoices.id, input.invoiceId), eq(invoices.companyId, tenant.id)))
    return true
  })
  if (settled === null) return { ok: false, error: "Cette facture ne peut pas recevoir de paiement." }
  if (settled === "over_balance") return { ok: false, error: "Le montant dépasse le solde de la facture." }

  await logEvent(input.invoiceId, "payment_added", `Paiement enregistré.`)
  if (settled) await logEvent(input.invoiceId, "updated", "Facture soldée : passée au statut « Payée ».")
  revalidate()
  return { ok: true }
}

/* -------------------------------------------------------------------------- */
/*  Annulation / suppression de brouillon                                     */
/* -------------------------------------------------------------------------- */

export async function cancelInvoice(invoiceId: number): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  const error = await db.transaction(async (tx) => {
    const inv = await lockOwnedInvoice(tx, invoiceId, tenant.id)
    if (!inv) return "Facture introuvable."
    // Une facture émise ou payée est un document figé : elle ne peut plus être
    // annulée comme un brouillon. La rectification passe par un avoir. Les
    // brouillons restent annulables comme avant, et les factures déjà
    // « cancelled » ne sont pas impactées (affichage préservé).
    if (inv.status === "issued" || inv.status === "paid") {
      return "Une facture émise ne peut pas être annulée directement : elle doit être rectifiée par un avoir."
    }
    await tx
      .update(invoices)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, tenant.id)))
    return null
  })
  if (error) return { ok: false, error }
  await logEvent(invoiceId, "cancelled", "Facture annulée.")
  revalidate()
  return { ok: true }
}

export async function deleteDraftInvoice(invoiceId: number): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  const error = await db.transaction(async (tx) => {
    const inv = await lockOwnedInvoice(tx, invoiceId, tenant.id)
    if (!inv) return "Facture introuvable."
    // Un document numéroté ne se supprime jamais, quel que soit son statut.
    if (inv.status !== "draft" || inv.number) return "Seul un brouillon peut être supprimé."
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId))
    await tx.delete(invoiceEvents).where(eq(invoiceEvents.invoiceId, invoiceId))
    await tx.delete(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, tenant.id)))
    return null
  })
  if (error) return { ok: false, error }
  revalidate()
  return { ok: true }
}

/* -------------------------------------------------------------------------- */
/*  Avoirs (notes de crédit) — rectification d'une facture émise              */
/* -------------------------------------------------------------------------- */

/**
 * Crée un BROUILLON d'avoir rectifiant une facture émise/payée. L'avoir reprend
 * les informations FIGÉES de la facture d'origine (client, véhicule, devise,
 * traitement TVA, identité vendeur) et référence son numéro/date. Il démarre en
 * brouillon : ses lignes restent modifiables (avoir partiel) jusqu'à l'émission.
 *
 * Garde-fous serveur (companyId résolu côté serveur, jamais depuis le client) :
 *  - facture d'origine appartenant à l'entreprise (sinon introuvable) ;
 *  - avoir impossible sur un brouillon (uniquement émise/payée) ;
 *  - avoir impossible depuis un autre avoir ;
 *  - motif obligatoire ;
 *  - facture déjà intégralement créditée => refus.
 * La facture d'origine n'est JAMAIS modifiée.
 *
 * mode "full"  => reprend toutes les lignes de la facture d'origine.
 * mode "partial" => reprend aussi toutes les lignes, à ajuster dans le brouillon.
 */
export async function createCreditNote(
  originalInvoiceId: number,
  mode: "full" | "partial",
  reason: string,
): Promise<ActionResult<{ invoiceId: number }>> {
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id

  const original = await loadOwnedInvoice(originalInvoiceId, companyId)
  if (!original) return { ok: false, error: "Facture introuvable." }
  if (isCreditNote(original.documentType)) {
    return { ok: false, error: "Un avoir ne peut pas être créé depuis un autre avoir." }
  }
  if (!CREDITABLE_INVOICE_STATUSES.includes(original.status as (typeof CREDITABLE_INVOICE_STATUSES)[number])) {
    return { ok: false, error: "Un avoir ne peut être créé que depuis une facture émise." }
  }
  const reasonCheck = validateCreditReason(reason)
  if (!reasonCheck.ok) return { ok: false, error: reasonCheck.error }

  // Plafond : refuse un nouvel avoir si la facture est déjà intégralement créditée.
  const { getIssuedCreditTotalCents } = await import("@/lib/invoice/queries")
  const alreadyIssued = await getIssuedCreditTotalCents(originalInvoiceId, companyId)
  if (alreadyIssued >= original.totalCents) {
    return { ok: false, error: "Cette facture est déjà intégralement créditée." }
  }

  const originalItems = await db
    .select()
    .from(invoiceItems)
    .where(eq(invoiceItems.invoiceId, originalInvoiceId))
    .orderBy(invoiceItems.sortOrder)

  // Quantité DÉJÀ créditée par ligne (avoirs émis attribués via
  // originalInvoiceItemId). Le brouillon ne reprend que le RESTE créditable :
  // gère correctement « avoir intégral » créé après un premier avoir partiel.
  const priorCredits = await db
    .select({
      status: invoices.status,
      itemOriginalId: invoiceItems.originalInvoiceItemId,
      quantity: invoiceItems.quantity,
    })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
    .where(
      and(
        eq(invoices.companyId, companyId),
        eq(invoices.documentType, CREDIT_NOTE_DOCUMENT_TYPE),
        eq(invoices.originalInvoiceId, originalInvoiceId),
      ),
    )
  const creditedByLine = new Map<number, number>()
  for (const r of priorCredits) {
    if (r.status === "draft" || r.status === "cancelled") continue
    if (r.itemOriginalId == null) continue
    creditedByLine.set(r.itemOriginalId, (creditedByLine.get(r.itemOriginalId) ?? 0) + Math.max(0, r.quantity))
  }
  const creditLines = originalItems
    .map((l) => ({ src: l, qty: remainingLineQuantity(l.quantity, creditedByLine.get(l.id) ?? 0) }))
    .filter((x) => x.qty > 0)
  if (creditLines.length === 0) {
    return { ok: false, error: "Cette facture est déjà intégralement créditée." }
  }

  const discountCents = creditNoteDiscountCents(
    await creditDiscountBasis(db, companyId, original, null),
    creditLines.map((x) => ({ kind: x.src.kind, quantity: x.qty, unitPriceCents: x.src.unitPriceCents })),
  )

  const invoiceId = await db.transaction(async (tx) => {
    const [cn] = await tx
      .insert(invoices)
      .values({
        companyId,
        // Un avoir n'est jamais rattaché à une réservation (évite la contrainte
        // unique bookingId ; l'avoir référence la facture, pas la réservation).
        bookingId: null,
        status: "draft",
        documentType: CREDIT_NOTE_DOCUMENT_TYPE,
        originalInvoiceId,
        creditReason: reasonCheck.reason,
        // Snapshot client figé, repris de la facture d'origine.
        customerName: original.customerName,
        customerEmail: original.customerEmail,
        customerPhone: original.customerPhone,
        customerAddress: original.customerAddress,
        customerType: original.customerType,
        customerCountry: original.customerCountry,
        customerLegalRegistrationNumber: original.customerLegalRegistrationNumber,
        customerLegalRegistrationScheme: original.customerLegalRegistrationScheme,
        customerVatNumber: original.customerVatNumber,
        // Snapshot véhicule.
        vehicleTypeName: original.vehicleTypeName,
        vehicleBrand: original.vehicleBrand,
        vehicleModel: original.vehicleModel,
        vehiclePlate: original.vehiclePlate,
        serviceDate: original.serviceDate,
        // Même devise + même traitement TVA que la facture d'origine.
        currencyCode: original.currencyCode,
        vatEnabled: original.vatEnabled,
        vatRate: original.vatRate,
        taxTreatment: original.taxTreatment,
        taxLegalMention: original.taxLegalMention,
        discountCents,
        depositCents: 0,
        // Snapshot émetteur repris tel quel (identité vendeur figée = celle de
        // la facture d'origine ; l'émission de l'avoir ne le réécrit pas).
        issuerName: original.issuerName,
        issuerEmail: original.issuerEmail,
        issuerPhone: original.issuerPhone,
        issuerAddress: original.issuerAddress,
        issuerSiret: original.issuerSiret,
        issuerIban: original.issuerIban,
        issuerBic: original.issuerBic,
        issuerCountry: original.issuerCountry,
        issuerLegalRegistrationNumber: original.issuerLegalRegistrationNumber,
        issuerLegalRegistrationScheme: original.issuerLegalRegistrationScheme,
        issuerVatNumber: original.issuerVatNumber,
        issuerLegalForm: original.issuerLegalForm,
        issuerLogoPathname: original.issuerLogoPathname,
        vatExemptNote: original.vatExemptNote,
        footerNote: original.footerNote,
        legalMentions: original.legalMentions,
      })
      .returning({ id: invoices.id })

    if (creditLines.length) {
      await tx.insert(invoiceItems).values(
        creditLines.map((x, i) => ({
          invoiceId: cn.id,
          kind: x.src.kind,
          label: x.src.label,
          description: x.src.description,
          // Reste créditable de la ligne (jamais plus que la quantité facturée).
          quantity: x.qty,
          unitPriceCents: x.src.unitPriceCents,
          sortOrder: i,
          // Rattachement à la ligne d'origine (plafonnement serveur ultérieur).
          originalInvoiceItemId: x.src.id,
        })),
      )
    }
    return cn.id
  })

  await recalcInvoice(invoiceId)
  await logEvent(
    invoiceId,
    "created",
    `Brouillon d'avoir (${mode === "full" ? "intégral" : "partiel"}) créé pour la facture ${original.number ?? originalInvoiceId}.`,
  )
  revalidate()
  return { ok: true, data: { invoiceId } }
}

/**
 * Émet un avoir : numérotation INDÉPENDANTE (AVO-AAAA-NNNN), gel définitif.
 * Dans une seule transaction, verrouille la facture d'origine ET la ligne
 * settings (FOR UPDATE) : deux émissions concurrentes sont sérialisées et ne
 * peuvent jamais faire dépasser le cumul des avoirs au-delà du total d'origine.
 */
export async function issueCreditNote(creditNoteId: number): Promise<ActionResult<{ number: string }>> {
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id

  const cn = await loadOwnedInvoice(creditNoteId, companyId)
  if (!cn) return { ok: false, error: "Avoir introuvable." }
  if (!isCreditNote(cn.documentType)) return { ok: false, error: "Ce document n'est pas un avoir." }
  if (cn.status !== "draft") return { ok: false, error: "Cet avoir est déjà émis." }
  if (cn.originalInvoiceId == null) return { ok: false, error: "Avoir non rattaché à une facture." }
  // L326 : un avoir est une facture rectificative, même exigence de profil complet.
  const issuerCtx = await loadIssuerContext(companyId)
  const missing = issuanceMissingItems(issuerCtx.s, issuerCtx.country)
  if (missing.length) return { ok: false, error: issuanceBlockedMessage(missing, "avoir") }

  const year = new Date().getFullYear()
  const originalInvoiceId = cn.originalInvoiceId

  const result = await db.transaction(async (tx) => {
    // Verrou + relecture de l'AVOIR lui-même : deux émissions concurrentes du
    // même avoir sont sérialisées ; la seconde le verra déjà « issued » et sera
    // refusée. Aucune double émission possible.
    const [cnLocked] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, creditNoteId), eq(invoices.companyId, companyId)))
      .limit(1)
      .for("update")
    if (!cnLocked) return { ok: false as const, error: "Avoir introuvable." }
    if (!isCreditNote(cnLocked.documentType)) return { ok: false as const, error: "Ce document n'est pas un avoir." }
    if (cnLocked.status !== "draft") return { ok: false as const, error: "Cet avoir est déjà émis." }
    if (cnLocked.originalInvoiceId == null) return { ok: false as const, error: "Avoir non rattaché à une facture." }

    // Verrou de la facture d'origine (sérialise vis-à-vis des autres avoirs).
    const [original] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, cnLocked.originalInvoiceId), eq(invoices.companyId, companyId)))
      .limit(1)
      .for("update")
    if (!original) return { ok: false as const, error: "Facture d'origine introuvable." }

    // Recalcul des totaux de l'avoir DANS la transaction, depuis ses lignes
    // courantes (source de vérité au moment de l'émission).
    const lines = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, creditNoteId))
    if (lines.length === 0) return { ok: false as const, error: "Ajoutez au moins une ligne avant d'émettre l'avoir." }
    const effectiveTax = resolveTaxCalculation({
      taxTreatment: normalizeTaxTreatment(cnLocked.taxTreatment),
      legacyVatEnabled: cnLocked.vatEnabled,
      vatRate: Number(cnLocked.vatRate),
    })
    // Avoirs frères (lus sous le verrou de la facture d'origine).
    const others = await tx
      .select({ id: invoices.id, status: invoices.status, totalCents: invoices.totalCents })
      .from(invoices)
      .where(
        and(
          eq(invoices.companyId, companyId),
          eq(invoices.documentType, CREDIT_NOTE_DOCUMENT_TYPE),
          eq(invoices.originalInvoiceId, original.id),
        ),
      )
    // L107 : remise au prorata, recalculée à l'émission (fait foi).
    const discountCents = creditNoteDiscountCents(await creditDiscountBasis(tx, companyId, original, creditNoteId), lines)
    const totals = computeInvoice({
      lines: lines.map((l) => ({ kind: l.kind as InvoiceLineKind, quantity: l.quantity, unitPriceCents: l.unitPriceCents })),
      discountCents,
      vatEnabled: effectiveTax.vatEnabled,
      vatRate: effectiveTax.vatRate,
      depositCents: 0,
      paidCents: 0,
    })
    const creditTotalCents = totals.totalCents

    // Cumul des avoirs DÉJÀ émis (hors celui-ci), calculé sous verrou.
    const alreadyIssued = others
      .filter((r) => r.id !== creditNoteId && r.status !== "draft" && r.status !== "cancelled")
      .reduce((sum, r) => sum + Math.max(0, r.totalCents), 0)

    const guard = canIssueCredit(original.totalCents, alreadyIssued, creditTotalCents)
    if (!guard.ok) return { ok: false as const, error: guard.error }

    // Compteur d'avoirs PROPRE à l'entreprise, verrouillé FOR UPDATE.
    const [s] = await tx.select().from(settingsTable).where(eq(settingsTable.companyId, companyId)).limit(1).for("update")
    // L326 : re-contrôle sous verrou (un autre onglet a pu vider le profil depuis).
    const missingLocked = issuanceMissingItems(s, issuerCtx.country)
    if (missingLocked.length) return { ok: false as const, error: issuanceBlockedMessage(missingLocked, "avoir") }
    const prefix = s?.creditNotePrefix || "AVO"
    const currentYear = s?.creditNoteCounterYear ?? 0
    const nextCounter = currentYear === year ? (s?.creditNoteCounter ?? 0) + 1 : 1
    await tx
      .update(settingsTable)
      .set({ creditNoteCounter: nextCounter, creditNoteCounterYear: year, updatedAt: new Date() })
      .where(eq(settingsTable.companyId, companyId))

    const num = `${prefix}-${year}-${String(nextCounter).padStart(4, "0")}`
    const issueDate = new Date().toISOString().slice(0, 10)

    // Totaux figés + statut. Un avoir ne « reste » jamais à régler : balance 0.
    await tx
      .update(invoices)
      .set({
        number: num,
        status: "issued",
        issueDate,
        itemsTotalCents: totals.itemsTotalCents,
        discountCents: totals.discountCents,
        netCents: totals.netCents,
        vatCents: totals.vatCents,
        totalCents: totals.totalCents,
        paidCents: 0,
        balanceCents: 0,
        // Avoir sur une facture antérieure à L107 : forme juridique actuelle figée ici.
        ...(cnLocked.issuerLegalForm
          ? {}
          : { issuerLegalForm: printedLegalForm(s?.legalForm, cnLocked.issuerCountry ?? issuerCtx.country) }),
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, creditNoteId))

    return { ok: true as const, number: num, creditTotalCents, currencyCode: cnLocked.currencyCode }
  })

  if (!result.ok) return { ok: false, error: result.error }

  await logEvent(creditNoteId, "issued", `Avoir émis sous le numéro ${result.number}.`)
  // Traçabilité : événement sur la facture d'origine (jamais modifiée par ailleurs).
  if (originalInvoiceId != null) {
    await logEvent(
      originalInvoiceId,
      "credit_note_issued",
      `Avoir ${result.number} émis (${formatMoney(result.creditTotalCents, result.currencyCode)}) sur cette facture.`,
    )
  }
  revalidate()
  return { ok: true, data: { number: result.number } }
}

/* -------------------------------------------------------------------------- */
/*  Envoi par email (avec PDF en pièce jointe)                                */
/* -------------------------------------------------------------------------- */

export async function sendInvoiceEmail(invoiceId: number): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  const companyId = tenant.id

  const inv = await loadOwnedInvoice(invoiceId, companyId)
  if (!inv) return { ok: false, error: "Facture introuvable." }
  if (inv.status === "draft") {
    return { ok: false, error: isCreditNote(inv.documentType) ? "Émettez l'avoir avant de l'envoyer." : "Émettez la facture avant de l'envoyer." }
  }
  if (!inv.customerEmail) return { ok: false, error: "Aucune adresse email client sur ce document." }

  const isCredit = isCreditNote(inv.documentType)

  const items = await db
    .select()
    .from(invoiceItems)
    .where(eq(invoiceItems.invoiceId, invoiceId))
    .orderBy(invoiceItems.sortOrder)

  // Référence de la facture d'origine (avoirs uniquement) : conserve son numéro
  // et sa date sur le PDF et dans l'email.
  let originalRef: { number: string | null; issueDate: string | null } | null = null
  if (isCredit && inv.originalInvoiceId != null) {
    const orig = await loadOwnedInvoice(inv.originalInvoiceId, companyId)
    if (orig) originalRef = { number: orig.number, issueDate: orig.issueDate }
  }

  const [s] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.companyId, companyId))
    .limit(1)
  const businessName = inv.issuerName || s?.businessName || tenant.name || "DetailFlow"

  // Génération du PDF (import différé : dépendances Node-only).
  // Factur-X pour les seuls pilotes et factures éligibles ; sinon PDF classique.
  const { renderInvoicePdfSafe } = await import("@/lib/invoice/facturx-invoice")
  const { getLogoDataUrl } = await import("@/lib/invoice/logo")
  const { invoiceEmail } = await import("@/lib/email/templates")
  const { sendEmail } = await import("@/lib/email/send")
  const { companyLogoEmailUrl, vehicleModelLabel } = await import("@/lib/email/client-layout")
  const { tenantPublicPathUrl } = await import("@/lib/tenant-shared")

  const logoDataUrl = await getLogoDataUrl(inv.issuerLogoPathname)
  const pdf = await renderInvoicePdfSafe({ companyId, invoice: inv, items, logoDataUrl, originalRef })

  // L119 : données d'AFFICHAGE de l'e-mail, toutes issues de la facture (déjà
  // scopée tenant) et du tenant de requireCompanyMember. Aucun montant recalculé.
  const firstService = items.find((it) => it.kind === "service") ?? items[0]
  const bookingUrl = tenantPublicPathUrl("/reservation", tenant.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
  const legalLine = [
    inv.issuerAddress?.replace(/\s*\r?\n\s*/g, ", ").trim(),
    inv.issuerSiret?.trim() ? `SIRET ${inv.issuerSiret.trim()}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const { subject, html } = invoiceEmail({
    customerName: inv.customerName,
    invoiceNumber: inv.number || (isCredit ? `Avoir ${invoiceId}` : `Facture ${invoiceId}`),
    totalCents: inv.totalCents,
    balanceCents: inv.balanceCents,
    currencyCode: inv.currencyCode,
    dueDate: inv.dueDate,
    businessName,
    businessEmail: inv.issuerEmail || s?.businessEmail,
    businessPhone: inv.issuerPhone || s?.businessPhone,
    // Un avoir ne réutilise jamais le corps d'email personnalisé « facture ».
    customBody: isCredit ? null : s?.invoiceEmailBody,
    isCreditNote: isCredit,
    originalRef,
    logoUrl: companyLogoEmailUrl(tenant.slug, Boolean(tenant.logoUrl)),
    vehicleLabel: vehicleModelLabel(inv.vehicleBrand, inv.vehicleModel) ?? inv.vehicleTypeName,
    serviceLine: firstService?.label ?? null,
    newBookingUrl: bookingUrl,
    legalLine: legalLine || null,
  })

  // Pour un avoir, le nom du fichier reste le numéro AVO-... (jamais FAC-...).
  const attachmentName = `${inv.number || (isCredit ? `avoir-${invoiceId}` : `facture-${invoiceId}`)}.pdf`

  const res = await sendEmail({
    to: inv.customerEmail,
    // Un avoir n'hérite jamais du sujet d'email « facture » configuré en paramètres.
    subject: isCredit ? subject : s?.invoiceEmailSubject?.trim() || subject,
    html,
    fromName: businessName,
    replyTo: inv.issuerEmail || s?.businessEmail || undefined,
    attachments: [{ filename: attachmentName, content: pdf }],
  })

  if (!res.ok) {
    return { ok: false, error: res.error || "Échec de l'envoi de l'email." }
  }

  await logEvent(
    invoiceId,
    "email_sent",
    `${isCredit ? "Avoir" : "Facture"} envoyé${isCredit ? "" : "e"} par email à ${inv.customerEmail}.`,
  )
  revalidate()
  return { ok: true }
}
