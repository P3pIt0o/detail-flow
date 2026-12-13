import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, Calendar, ClipboardCheck, Clock, Mail, MapPin, Navigation, Phone, User } from "lucide-react"
import { getVisitReport } from "@/lib/visits/store"
import { buildMapsDirectionsUrl, ADDRESS_INCOMPLETE_LABEL } from "@/lib/notifications/maps"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { getBookingDetail } from "@/lib/admin/queries"
import { getInvoiceByBookingId } from "@/lib/invoice/queries"
import { getServices, getVehicleTypes, getOptions } from "@/lib/booking/queries"
import { getBookingRefundInfo } from "@/lib/payments/refunds"
import { listPaymentsForBooking } from "@/lib/payments/queries"
import { getBookingGiftSummary } from "@/lib/gift-cards/queries"
import { computeRemainingCents } from "@/lib/gift-cards/logic"
import { paymentRefundStatusLabel, refundDialogVisibility } from "@/lib/payments/refund-logic"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { can } from "@/lib/team/permissions"
import { canSeeBooking, getTeamContext, listStaff } from "@/lib/team/staff"
import { bookingStaff } from "@/lib/team/staff-schema"
import { BookingStaffForm } from "@/components/admin/team-staff-panel"
import { AGENDA_BLOCKING_STATUSES } from "@/lib/admin/agenda-slots"
import { StatusBadge } from "@/components/admin/status-badge"
import { BookingStatusActions } from "@/components/admin/booking-status-actions"
import { InvoiceButton } from "@/components/admin/invoice-button"
import { BookingNotes } from "@/components/admin/booking-notes"
import { BookingEditDialog } from "@/components/admin/booking-edit-dialog"
import { BookingDeleteButton } from "@/components/admin/booking-delete-button"
import { RefundPaymentDialog } from "@/components/admin/refund-payment-dialog"
import { PublishVisitCard } from "@/components/flow/social/publish-visit-card"
import { formatPrice, formatDuration, formatDateLong } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"
import type { BookingStatus } from "@/lib/booking/status"

export const metadata: Metadata = { title: "Détail réservation" }
export const dynamic = "force-dynamic"

export default async function ReservationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tenant?: string }>
}) {
  const { role, isSuperAdmin, tenant: currentTenant, user } = await requireCompanyMember(ALL_ROLES)
  const { id } = await params
  const { tenant } = await searchParams
  const numId = Number(id)
  if (!Number.isInteger(numId)) notFound()

  const data = await getBookingDetail(numId, currentTenant.id)
  if (!data) notFound()
  const { booking, items } = data

  // L94 — Collaborateur : seulement SES rendez-vous (fermé par défaut) ; gérant : peut changer le collaborateur.
  if (!(await canSeeBooking(currentTenant.id, { role, isSuperAdmin, user }, booking.id))) notFound()
  const team = await getTeamContext(currentTenant.id)
  let staffUi: { current: number | null; staff: { id: number; name: string }[] } | null = null
  // Un rendez-vous annulé n'a plus d'attribution à changer.
  if (team && (can(role, "team") || isSuperAdmin) && (AGENDA_BLOCKING_STATUSES as readonly string[]).includes(booking.status)) {
    const [staffList, assigned] = await Promise.all([
      listStaff(currentTenant.id, true),
      db.select({ staffId: bookingStaff.staffId }).from(bookingStaff).where(and(eq(bookingStaff.companyId, currentTenant.id), eq(bookingStaff.bookingId, booking.id))).limit(1),
    ])
    staffUi = { current: assigned[0]?.staffId ?? null, staff: staffList.map((s) => ({ id: s.id, name: s.displayName })) }
  }

  const existingInvoice = await getInvoiceByBookingId(booking.id)
  const [services, vehicleTypes, options] = await Promise.all([
    getServices(),
    getVehicleTypes(),
    getOptions(),
  ])

  // Remboursements : droit financier réservé OWNER/ADMIN (et super-admin en
  // assistance). Le contrôle est RÉ-appliqué côté serveur dans l'action ;
  // ceci ne fait que masquer l'UI. Lecture bornée au tenant courant.
  const isManager = isSuperAdmin || can(role, "team")
  const canRefund = isSuperAdmin || role === "OWNER" || role === "ADMIN"
  const refundInfo = canRefund ? await getBookingRefundInfo(booking.id, currentTenant.id) : { payments: [] }
  const refundablePayments = refundInfo.payments
  // Suggestion d'avoir : uniquement informative, jamais de création auto d'un
  // document légal. Affichée si une facture existe ET qu'un remboursement a été
  // enregistré sur la réservation.
  const hasAnyRefund = refundablePayments.some((p) => p.refunds.length > 0)
  // L115 : le bouton disparaît quand plus rien n'est remboursable (géré dans
  // la fenêtre), mais la fenêtre reste rendue pour garder son message de
  // confirmation ; statut et historique restent visibles dans « Paiement en ligne ».
  const refundDialog = refundDialogVisibility(refundablePayments)
  const suggestCreditNote = Boolean(existingInvoice) && hasAnyRefund
  // L105 : compte rendu interne (rien sans la migration) et écran « Fin de visite ».
  const report = await getVisitReport(currentTenant.id, booking.id)
  const canFinishVisit = !booking.isDemoData && (booking.status === "confirmed" || booking.status === "completed")

  // L74 — part réglée par carte cadeau et reste à encaisser (bornés au tenant).
  const gift = await getBookingGiftSummary(currentTenant.id, booking.id)
  const onlinePaidCents =
    gift.cents > 0
      ? (await listPaymentsForBooking(booking.id, currentTenant.id))
          .filter((p) => p.status === "paid" || p.status === "partially_refunded")
          .reduce((sum, p) => sum + p.grossAmountCents - p.refundedAmountCents, 0)
      : 0

  return (
    <div className="space-y-6">
      <Link
        href={withTenant("/admin/reservations", tenant ?? null)}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Retour aux réservations
      </Link>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">{booking.customerName}</h1>
            <StatusBadge status={booking.status} />
          </div>
          <p className="font-mono text-sm text-muted-foreground">{booking.reference}</p>
          {staffUi && (
            <div className="mt-2">
              <BookingStaffForm bookingId={booking.id} staff={staffUi.staff} currentId={staffUi.current} />
            </div>
          )}
        </div>
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
          {canFinishVisit && (
            <Link
              href={withTenant(`/admin/reservations/${booking.id}/fin-de-visite`, tenant ?? null)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <ClipboardCheck className="h-4 w-4" /> Fin de visite
            </Link>
          )}
          {/* L94 : actions de gérant masquées au Collaborateur (le serveur les refuse aussi). */}
          {isManager && (
            <>
              <BookingEditDialog
                bookingId={booking.id}
                booking={{
                  date: booking.date,
                  startTime: booking.startTime,
                  customerName: booking.customerName,
                  customerEmail: booking.customerEmail,
                  customerPhone: booking.customerPhone,
                  address: booking.address,
                  notes: booking.notes,
                }}
                items={items}
                services={services}
                vehicleTypes={vehicleTypes}
                options={options}
              />
              <InvoiceButton
                bookingId={booking.id}
                bookingStatus={booking.status}
                existingInvoiceId={existingInvoice?.id ?? null}
              />
              {canRefund && refundDialog.render && (
                <RefundPaymentDialog bookingId={booking.id} payments={refundablePayments} />
              )}
              <BookingStatusActions bookingId={booking.id} status={booking.status as BookingStatus} />
              <BookingDeleteButton bookingId={booking.id} />
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Colonne principale */}
        <div className="space-y-6 lg:col-span-2">
          {/* Rendez-vous */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Rendez-vous
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Info icon={Calendar} label="Date" value={formatDateLong(booking.date)} />
              <Info
                icon={Clock}
                label="Horaire"
                value={`${booking.startTime} – ${booking.endTime} (${formatDuration(booking.totalDurationMin)})`}
              />
              <div className="sm:col-span-2">
                <Info icon={MapPin} label="Adresse" value={booking.address} />
                {/* Itinéraire Google Maps (LOT D #2) : lien direct si l'adresse
                    est exploitable, sinon mention non trompeuse. Le lien ne
                    contient QUE l'adresse (aucune donnée personnelle). */}
                {(() => {
                  const mapsUrl = buildMapsDirectionsUrl(booking.address)
                  return mapsUrl ? (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
                    >
                      <Navigation className="h-4 w-4" /> Me rendre à l&apos;adresse
                    </a>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">{ADDRESS_INCOMPLETE_LABEL}</p>
                  )
                })()}
              </div>
            </div>
          </section>

          {/* Prestations */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Prestations ({items.length} véhicule{items.length > 1 ? "s" : ""})
            </h2>
            <div className="space-y-4">
              {items.map((item) => (
                <div key={item.id} className="rounded-lg border border-border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-foreground">{item.serviceName}</p>
                      <p className="text-sm text-muted-foreground">{item.vehicleTypeName}</p>
                      {(item.vehicleBrand || item.vehicleModel || item.vehiclePlate) && (
                        <p className="mt-0.5 text-sm text-foreground">
                          {[item.vehicleBrand, item.vehicleModel].filter(Boolean).join(" ")}
                          {item.vehiclePlate ? ` · ${item.vehiclePlate}` : ""}
                        </p>
                      )}
                    </div>
                    <span className="font-medium text-foreground">{formatPrice(item.priceCents)}</span>
                  </div>
                  {item.options.length > 0 && (
                    <ul className="mt-3 space-y-1 border-t border-border pt-3">
                      {item.options.map((opt) => (
                        <li key={opt.id} className="flex justify-between text-sm text-muted-foreground">
                          <span>+ {opt.optionName}</span>
                          <span>{formatPrice(opt.priceCents)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Notes internes */}
          {isManager ? (
            <BookingNotes bookingId={booking.id} initialNotes={booking.notes ?? ""} />
          ) : (
            booking.notes && <p className="whitespace-pre-line rounded-xl border border-border bg-card p-5 text-sm text-foreground">{booking.notes}</p>
          )}

          {/* L105 — compte rendu de fin de visite (interne ; L160 : photos envoyées seulement sur activation) */}
          {report && (report.note || report.photos.length > 0) && (
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Compte rendu de visite
              </h2>
              {report.note && <p className="whitespace-pre-line text-sm text-foreground">{report.note}</p>}
              {report.photos.length > 0 && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {report.photos.length} photo{report.photos.length > 1 ? "s" : ""} ·{" "}
                  <Link
                    href={withTenant(`/admin/reservations/${booking.id}/fin-de-visite`, tenant ?? null)}
                    className="font-medium text-primary underline-offset-2 hover:underline"
                  >
                    Voir
                  </Link>
                </p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Compte rendu interne. Les photos ne sont envoyées au client que si vous activez l&apos;envoi.
              </p>
            </section>
          )}
        </div>

        {/* Colonne latérale */}
        <div className="space-y-6">
          {/* L127 — visite terminée : publier l'avant/après (OWNER/ADMIN, Instagram connecté). */}
          <PublishVisitCard
            companyId={currentTenant.id}
            bookingId={booking.id}
            canPublish={canRefund}
            tenant={tenant ?? null}
          />
          {/* Contact */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Contact
            </h2>
            <div className="space-y-3">
              <Info icon={User} label="Nom" value={booking.customerName} />
              <Info icon={Mail} label="Email" value={booking.customerEmail} href={`mailto:${booking.customerEmail}`} />
              <Info icon={Phone} label="Téléphone" value={booking.customerPhone} href={`tel:${booking.customerPhone}`} />
            </div>
          </section>

          {/* Récapitulatif financier */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Montants
            </h2>
            <dl className="space-y-2 text-sm">
              <Line label="Prestations" value={formatPrice(booking.servicesCents)} />
              {booking.optionsCents > 0 && <Line label="Options" value={formatPrice(booking.optionsCents)} />}
              <Line
                label={`Déplacement${Number(booking.billedDistanceKm) > 0 ? ` (${booking.billedDistanceKm} km)` : ""}`}
                value={booking.travelFeeCents > 0 ? formatPrice(booking.travelFeeCents) : "Offert"}
              />
              <div className="border-t border-border pt-2">
                <Line label="Total" value={formatPrice(booking.totalCents)} strong />
              </div>
              {booking.depositCents > 0 && (
                <Line label="Acompte demandé" value={formatPrice(booking.depositCents)} accent />
              )}
              {gift.cents > 0 && (
                <>
                  {gift.items.map((g) => (
                    <Line key={g.code} label={`Carte cadeau ${g.code}`} value={`−${formatPrice(g.amountCents)}`} />
                  ))}
                  {onlinePaidCents > 0 && <Line label="Payé en ligne" value={`−${formatPrice(onlinePaidCents)}`} />}
                  <Line
                    label="Reste à encaisser"
                    value={formatPrice(
                      computeRemainingCents({
                        totalCents: booking.totalCents,
                        onlineCents: onlinePaidCents,
                        giftCents: gift.cents,
                      }),
                    )}
                    strong
                  />
                </>
              )}
            </dl>
            {suggestCreditNote && (
              <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground text-pretty">
                Un remboursement a été enregistré et une facture existe pour cette réservation. Pensez à créer un avoir
                si nécessaire : le remboursement financier ne génère pas automatiquement de document comptable.
              </p>
            )}
          </section>

          {/* Paiement en ligne (L115) : statut de remboursement, OWNER/ADMIN */}
          {canRefund && refundablePayments.length > 0 && (
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Paiement en ligne
              </h2>
              <div className="space-y-4">
                {refundablePayments.map((p) => {
                  const label = paymentRefundStatusLabel(p.status)
                  return (
                    <div key={p.paymentId} className="space-y-2">
                      <dl className="space-y-2 text-sm">
                        <Line
                          label={p.type === "deposit" ? "Acompte" : "Paiement intégral"}
                          value={formatPrice(p.grossAmountCents)}
                        />
                        {p.refundedAmountCents > 0 && (
                          <Line label="Remboursé" value={formatPrice(p.refundedAmountCents)} />
                        )}
                      </dl>
                      {label && (
                        <span
                          className={
                            p.status === "refunded"
                              ? "inline-flex rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground"
                              : "inline-flex rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-300"
                          }
                        >
                          {label}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function Info({
  icon: Icon,
  label,
  value,
  href,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string
  href?: string
  className?: string
}) {
  const content = href ? (
    <a href={href} className="text-foreground underline-offset-2 hover:underline">
      {value}
    </a>
  ) : (
    <span className="text-foreground">{value}</span>
  )
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="mt-0.5 text-sm">{content}</p>
    </div>
  )
}

function Line({
  label,
  value,
  strong,
  accent,
}: {
  label: string
  value: string
  strong?: boolean
  accent?: boolean
}) {
  return (
    <div className="flex justify-between">
      <dt className={strong ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</dt>
      <dd
        className={
          accent
            ? "font-semibold text-primary"
            : strong
              ? "font-semibold text-foreground"
              : "text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  )
}
