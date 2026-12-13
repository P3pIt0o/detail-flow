import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { invoices, payments, settings } from "@/lib/db/schema"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { getBookingDetail } from "@/lib/admin/queries"
import { COLLECTED_STATUSES } from "@/lib/admin/financials"
import { displayPersonName, firstNameOf } from "@/lib/admin/person-name"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { withTenant } from "@/lib/tenant-link"
import { formatPrice } from "@/lib/format"
import { getBookingGiftSummary } from "@/lib/gift-cards/queries"
import { nextVisitMessage } from "@/lib/visits/rules"
import { getShareDefault, getVisitReport, getVisitShareChoice, visitReportsReady, visitShareReady } from "@/lib/visits/store"
import { VisitFlow } from "@/components/admin/visit/visit-flow"
import { DebriefCard } from "@/components/flow/debrief-card"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { canSeeBooking } from "@/lib/team/staff"
import { flowMemoryReady } from "@/lib/flow/memory/store"
import { getDebrief, getVisitMinutes } from "@/lib/flow/debrief/store"
import { getFlowDebriefPack } from "@/lib/flow/packs"

export const metadata: Metadata = { title: "Fin de visite" }
export const dynamic = "force-dynamic"

/**
 * L105 — écran « Fin de visite ». Entreprise résolue côté serveur ; réservation lue
 * filtrée par `companyId`. Démonstration ou statut non terminable → fiche réservation.
 */
export default async function FinishVisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tenant?: string }>
}) {
  const member = await requireCompanyMember(ALL_ROLES)
  const { tenant: company } = member
  const companyId = company.id
  const { id } = await params
  const { tenant } = await searchParams
  const numId = Number(id)
  if (!Number.isInteger(numId)) notFound()
  if (!(await canSeeBooking(companyId, member, numId))) notFound()

  const detail = await getBookingDetail(numId, companyId)
  if (!detail) notFound()
  const { booking, items } = detail
  const backHref = withTenant(`/admin/reservations/${booking.id}`, tenant ?? null)
  if (booking.isDemoData || (booking.status !== "confirmed" && booking.status !== "completed")) redirect(backHref)

  const [report, ready, [invoice], [paid], [s]] = await Promise.all([
    getVisitReport(companyId, booking.id),
    visitReportsReady(),
    db
      .select({ status: invoices.status, balanceCents: invoices.balanceCents })
      .from(invoices)
      .where(and(eq(invoices.bookingId, booking.id), eq(invoices.companyId, companyId), eq(invoices.documentType, "invoice")))
      .limit(1),
    db
      .select({ cents: sql<number>`coalesce(sum(${payments.grossAmountCents} - coalesce(${payments.refundedAmountCents}, 0)), 0)::int` })
      .from(payments)
      .where(and(eq(payments.companyId, companyId), eq(payments.bookingId, booking.id), inArray(payments.status, [...COLLECTED_STATUSES]))),
    db.select({ vatEnabled: settings.vatEnabled, businessName: settings.businessName }).from(settings).where(eq(settings.companyId, companyId)).limit(1),
  ])

  // L160 : choix enregistré, sinon le réglage par défaut tant que la visite n'est pas terminée.
  const shareReady = ready && (await visitShareReady())
  const shareChoice = shareReady ? await getVisitShareChoice(companyId, booking.id) : null
  const sendPhotos = shareReady && (shareChoice ?? (booking.status === "confirmed" && (await getShareDefault(companyId))))

  // Reste à payer : solde de la facture émise ; sans facture, total moins l'acompte prévu
  // (ce que la facture déduira), inconnu si la TVA s'ajoute.
  const paidOnline = Number(paid?.cents ?? 0)
  const gift = (await getBookingGiftSummary(companyId, booking.id)).cents
  const vat = Boolean(s?.vatEnabled)
  let remainingCents: number | null
  let remainingKnown: boolean
  if (invoice && invoice.status !== "draft") {
    remainingCents = invoice.status === "issued" ? Math.max(0, invoice.balanceCents) : 0
    remainingKnown = true
  } else if (vat) {
    remainingCents = null
    remainingKnown = false
  } else {
    // L74 : la part carte cadeau est déjà réglée (la facture en déduit max(acompte, carte)) : jamais encaissée deux fois.
    const deducted = gift > 0 ? Math.min(booking.totalCents, Math.max(booking.depositCents, gift)) : booking.depositCents
    remainingCents = Math.max(0, booking.totalCents - Math.max(deducted, paidOnline + gift))
    remainingKnown = true
  }
  const paidInFull = !invoice && !vat && booking.totalCents > 0 && paidOnline + gift >= booking.totalCents

  const notes: string[] = []
  if (!invoice && gift > 0) {
    notes.push(`${formatPrice(gift)} réglés par carte cadeau : ne les encaissez pas une seconde fois.`)
  } else if (!invoice && paidOnline > booking.depositCents) {
    notes.push(`${formatPrice(paidOnline)} déjà payés en ligne : ne les encaissez pas une seconde fois.`)
  }

  const vehicles = Array.from(
    new Set(items.map((i) => [i.vehicleBrand, i.vehicleModel].filter(Boolean).join(" ").trim() || i.vehicleTypeName).filter(Boolean)),
  )
  const services = Array.from(new Set(items.map((i) => i.serviceName).filter(Boolean)))
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN

  // L129 — débrief : tout membre ayant accès à cet écran (D11), droit `flow`, migration appliquée.
  const debriefOn =
    showFlow({ customSiteKey: company.customSiteKey ?? null }) &&
    (await canUseFeature(companyId, "flow").catch(() => false)) &&
    (await flowMemoryReady())
  const dp = getFlowDebriefPack()
  const debrief = debriefOn ? (
    <DebriefCard
      bookingId={booking.id}
      tenant={tenant ?? null}
      initial={await getDebrief(companyId, booking.id).catch(() => null)}
      initialMinutes={await getVisitMinutes(companyId, booking.id).catch(() => null)}
      texts={{
        title: dp.title,
        durationLabel: dp.durationLabel,
        issueLabel: dp.issueLabel,
        durations: dp.durations,
        noIssue: dp.noIssue,
        issues: dp.issues,
        notePlaceholder: dp.notePlaceholder,
        save: dp.save,
        noThanks: dp.noThanks,
      }}
    />
  ) : null

  return (
    <VisitFlow
      bookingId={booking.id}
      companyId={companyId}
      tenant={tenant ?? null}
      title={[displayPersonName(booking.customerName), vehicles.join(", "), services.join(" · ")].filter(Boolean).join(" · ")}
      status={booking.status}
      backHref={backHref}
      photos={(report?.photos ?? []).map((ph) => ({
        ...ph,
        url: `/api/admin/visit-photo/media?p=${encodeURIComponent(ph.pathname)}`,
      }))}
      note={report?.note ?? ""}
      reportReady={ready}
      shareReady={shareReady}
      sendPhotos={sendPhotos}
      remainingCents={remainingCents}
      remainingKnown={remainingKnown}
      paidInFull={paidInFull}
      notes={notes}
      message={nextVisitMessage({
        firstName: firstNameOf(booking.customerName),
        services,
        bookingUrl: humanReservationUrl(company.slug, rootDomain),
        businessName: s?.businessName ?? company.name ?? null,
      })}
      sameServices={services.join(", ")}
      debrief={debrief}
      canOpenInvoice={member.isSuperAdmin || member.role !== "EMPLOYEE"}
    />
  )
}
