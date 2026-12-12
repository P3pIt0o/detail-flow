"use server"

/**
 * L105 — actions de l'écran « Fin de visite ».
 *
 * SÉCURITÉ : `companyId` vient UNIQUEMENT de `requireCompanyMember()` ; tout identifiant
 * reçu du navigateur (réservation, chemin de photo) est re-vérifié comme appartenant à
 * l'entreprise. L'encaissement réutilise les actions EXISTANTES (statut, facture,
 * émission, paiement), avec leurs droits et quotas ; le montant est limité au solde.
 */

import { revalidatePath } from "next/cache"
import { del } from "@vercel/blob"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { invoices } from "@/lib/db/schema"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { updateBookingStatus } from "@/app/admin/(dashboard)/actions"
import { addInvoicePayment, createInvoiceFromBooking, issueInvoice } from "@/lib/invoice/actions"
import { capToBalance, cleanNote, isPaymentMethod, isVisitPhotoKind, parseVisitPhotoPath } from "@/lib/visits/rules"
import { addVisitPhoto, claimPayment, ownedBooking, releasePayment, removeVisitPhoto, saveVisitNote, setVisitShareChoice } from "@/lib/visits/store"
import { todayInTimezone } from "@/lib/admin/queries"
import { debriefFollowUp, debriefKeys, parseDebrief, parseRealMinutes, type DebriefFollowUp } from "@/lib/flow/debrief/model"
import { saveDebrief, saveVisitMinutes } from "@/lib/flow/debrief/store"
import { getFlowDebriefPack, getFlowTipsPack } from "@/lib/flow/packs"
import { surchargeAlreadyListed, takeMomentTip } from "@/lib/flow/tips/service"
import { canUseFeature } from "@/lib/licensing/enforce"
import { canSeeBooking } from "@/lib/team/staff"

type Result = { ok: true } | { ok: false; error: string }

const NOT_FOUND = "Réservation introuvable."
const UNAVAILABLE = "Photos et compte rendu bientôt disponibles."

function refresh(bookingId: number) {
  revalidatePath("/admin")
  revalidatePath(`/admin/reservations/${bookingId}`)
  revalidatePath(`/admin/reservations/${bookingId}/fin-de-visite`)
}

/** Réservation de l'entreprise courante, hors démonstration. */
async function visitOf(bookingId: number) {
  const member = await requireCompanyMember(ALL_ROLES)
  const { tenant, isSuperAdmin, role } = member
  const booking = await ownedBooking(tenant.id, bookingId)
  // L94 : en mode équipe, le rendez-vous d'un autre collaborateur est « introuvable ».
  const allowed = booking && !booking.isDemo && (await canSeeBooking(tenant.id, member, booking.id))
  return { companyId: tenant.id, timezone: tenant.timezone, isSuperAdmin, role, booking: allowed ? booking : null }
}

export async function saveVisitNoteAction(bookingId: number, note: string): Promise<Result> {
  const { companyId, booking } = await visitOf(bookingId)
  if (!booking) return { ok: false, error: NOT_FOUND }
  if (!(await saveVisitNote(companyId, booking.id, cleanNote(note)))) return { ok: false, error: UNAVAILABLE }
  return { ok: true }
}

/** L160 — interrupteur « Envoyer l'avant / après au client » de la visite. */
export async function setVisitShareAction(bookingId: number, send: boolean): Promise<Result> {
  const { companyId, booking } = await visitOf(bookingId)
  if (!booking) return { ok: false, error: NOT_FOUND }
  if (!(await setVisitShareChoice(companyId, booking.id, send === true))) return { ok: false, error: "Envoi au client bientôt disponible." }
  refresh(booking.id)
  return { ok: true }
}

export async function recordVisitPhotoAction(bookingId: number, kind: string, pathname: string): Promise<Result> {
  const { companyId, booking } = await visitOf(bookingId)
  if (!booking) return { ok: false, error: NOT_FOUND }
  if (!isVisitPhotoKind(kind)) return { ok: false, error: "Photo invalide." }
  const parsed = parseVisitPhotoPath(companyId, pathname)
  if (!parsed || parsed.bookingId !== booking.id) return { ok: false, error: "Photo invalide." }
  if (!(await addVisitPhoto(companyId, booking.id, { kind, pathname }))) {
    return { ok: false, error: "Photo non enregistrée (12 photos au plus par visite)." }
  }
  refresh(booking.id)
  return { ok: true }
}

export async function deleteVisitPhotoAction(bookingId: number, pathname: string): Promise<Result> {
  const { companyId, booking } = await visitOf(bookingId)
  if (!booking) return { ok: false, error: NOT_FOUND }
  const parsed = parseVisitPhotoPath(companyId, pathname)
  if (!parsed || parsed.bookingId !== booking.id) return { ok: false, error: "Photo introuvable." }
  if (!(await removeVisitPhoto(companyId, booking.id, pathname))) return { ok: false, error: "Photo introuvable." }
  try {
    await del(pathname)
  } catch (e) {
    // La photo n'est plus liée à la visite ; un fichier resté dans le Blob n'est plus lisible (route vérifiée).
    console.log("[visit] fichier non supprimé:", e instanceof Error ? e.message : e)
  }
  refresh(booking.id)
  return { ok: true }
}

export type DebriefResult =
  | { ok: true; title: string; tip: { title: string; text: string } | null; tipPrefix: string; later: string; manufacturer: string; suggestions: DebriefFollowUp["suggestions"] }
  | { ok: false; error: string }

/**
 * L129 — « Débrief en 20 secondes » : ouvert à tout membre qui accède à Fin de visite (D11).
 * Réservation re-vérifiée (tenant courant, hors démonstration) ; valeurs validées contre le pack.
 */
export async function saveDebriefAction(
  bookingId: number,
  input: { duration?: unknown; issues?: unknown; note?: unknown; minutes?: unknown },
): Promise<DebriefResult> {
  const { companyId, booking, isSuperAdmin, role } = await visitOf(Number(bookingId))
  if (!booking) return { ok: false, error: NOT_FOUND }
  if (booking.status !== "confirmed" && booking.status !== "completed") return { ok: false, error: NOT_FOUND }
  if (!(await canUseFeature(companyId, "flow"))) return { ok: false, error: "Flow n'est pas disponible avec votre formule." }
  const pack = getFlowDebriefPack()
  const parsed = parseDebrief(input, pack.issues.map((i) => i.key))
  if (!parsed.ok) return { ok: false, error: parsed.error }
  const real = parseRealMinutes(input.minutes)
  if (!real.ok) return { ok: false, error: real.error }
  if (!(await saveDebrief(companyId, booking.id, parsed.value))) return { ok: false, error: "Débrief bientôt disponible." }
  // L141 — champ absent : la valeur enregistrée reste ; champ vidé : elle est retirée.
  const timeLost = input.minutes !== undefined && !(await saveVisitMinutes(companyId, booking.id, real.value)) && real.value != null
  revalidatePath("/admin/flow")
  // L155 : astuce « au bon moment » avec mémoire (jamais deux fois la même, interrupteur respecté).
  // Employé et super-admin en assistance : conseil L129 d'avant (D11), sans aucune écriture de la mémoire en leur nom.
  const tips = getFlowTipsPack()
  let follow = debriefFollowUp(parsed.value, pack)
  let tipPrefix = ""
  if (tips && !isSuperAdmin && role !== "EMPLOYEE") {
    const moment = await takeMomentTip(companyId, tips, debriefKeys(parsed.value))
    if (moment.ready) {
      const listed = await surchargeAlreadyListed(companyId, tips, parsed.value.issues)
      follow = debriefFollowUp(parsed.value, pack, { tip: false, surchargeListed: listed })
      if (moment.tip) {
        follow = { ...follow, tip: { title: moment.tip.titre, text: moment.tip.texte } }
        tipPrefix = tips.texts.prefix
      }
    }
  }
  const title = timeLost ? `${pack.saved} Le temps passé n'a pas encore pu être enregistré.` : pack.saved
  return { ok: true, title, tip: follow.tip, tipPrefix, later: tips?.texts.later ?? pack.noThanks, manufacturer: pack.manufacturer, suggestions: follow.suggestions }
}

export type FinishVisitInput = {
  bookingId: number
  /** null : terminer sans encaisser. */
  collect: { method: string; amountCents: number } | null
  /** L160 — état de l'interrupteur à l'écran ; absent : choix enregistré inchangé. */
  sendPhotos?: boolean
}

export type FinishVisitResult =
  | { ok: true; invoiceId: number | null; collectedCents: number }
  | { ok: false; error: string; completed?: boolean; invoiceId?: number }

export async function finishVisitAction(input: FinishVisitInput): Promise<FinishVisitResult> {
  const collect = input.collect
  if (collect && !isPaymentMethod(collect.method)) return { ok: false, error: "Moyen de paiement invalide." }
  if (collect && !(Number.isFinite(collect.amountCents) && collect.amountCents > 0)) {
    return { ok: false, error: "Montant invalide." }
  }

  const { companyId, timezone, booking } = await visitOf(input.bookingId)
  if (!booking) return { ok: false, error: NOT_FOUND }
  if (booking.status !== "confirmed" && booking.status !== "completed") {
    return { ok: false, error: "Cette réservation ne peut pas être terminée." }
  }

  // L160 : enregistré AVANT la fin de prestation, dont l'e-mail lit ce choix.
  if (typeof input.sendPhotos === "boolean") await setVisitShareChoice(companyId, booking.id, input.sendPhotos)

  if (booking.status === "confirmed") {
    const status = await updateBookingStatus(booking.id, "completed")
    if (!status.ok) return { ok: false, error: status.error ?? "La visite n'a pas pu être terminée." }
  }
  refresh(booking.id)
  if (!collect) return { ok: true, invoiceId: null, collectedCents: 0 }

  // Un seul encaissement à la fois par visite (deux appareils, double envoi réseau) :
  // verrou pris AVANT de lire le solde, relâché après l'enregistrement du paiement.
  const lock = await claimPayment(companyId, booking.id)
  if (lock === "unavailable") {
    return { ok: false, completed: true, error: "Visite terminée. Encaissez depuis la facture de la réservation." }
  }
  if (lock === "busy") return { ok: false, completed: true, error: "Un encaissement est déjà en cours pour cette visite." }
  try {
    return await collectPayment(companyId, booking.id, collect, timezone)
  } finally {
    await releasePayment(companyId, booking.id)
  }
}

async function collectPayment(
  companyId: number,
  bookingId: number,
  collect: { method: string; amountCents: number },
  timezone: string | null | undefined,
): Promise<FinishVisitResult> {
  const booking = { id: bookingId }
  const created = await createInvoiceFromBooking(booking.id)
  if (!created.ok) return { ok: false, completed: true, error: created.error }
  if (!created.data) return { ok: false, completed: true, error: "La facture n'a pas pu être créée." }
  const invoiceId = created.data.invoiceId

  const readInvoice = async () => {
    const [row] = await db
      .select({ status: invoices.status, balanceCents: invoices.balanceCents, documentType: invoices.documentType })
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.companyId, companyId)))
      .limit(1)
    return row ?? null
  }

  let invoice = await readInvoice()
  if (!invoice || invoice.documentType !== "invoice") return { ok: false, completed: true, invoiceId, error: "Facture introuvable." }
  if (invoice.status === "draft") {
    const issued = await issueInvoice(invoiceId)
    if (!issued.ok) return { ok: false, completed: true, invoiceId, error: issued.error ?? "La facture n'a pas pu être émise." }
    invoice = await readInvoice()
  }
  if (!invoice || invoice.status === "cancelled") return { ok: false, completed: true, invoiceId, error: "Facture annulée." }

  const amount = invoice.status === "issued" ? capToBalance(collect.amountCents, invoice.balanceCents) : 0
  if (amount > 0) {
    const paid = await addInvoicePayment({
      invoiceId,
      amountCents: amount,
      method: collect.method,
      // Date du jour dans le fuseau de l'entreprise (pas en UTC).
      paidAt: todayInTimezone(timezone),
      note: null,
    })
    if (!paid.ok) return { ok: false, completed: true, invoiceId, error: paid.error ?? "Le paiement n'a pas pu être enregistré." }
  }
  return { ok: true, invoiceId, collectedCents: amount }
}
