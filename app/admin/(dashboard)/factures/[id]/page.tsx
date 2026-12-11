import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { getInvoiceDetail } from "@/lib/invoice/queries"
import { buildFacturXNotice } from "@/lib/invoice/facturx-messages"
import { InvoiceEditor } from "@/components/admin/invoice-editor"
import { InvoiceView } from "@/components/admin/invoice-view"
import { PublishVisitCard } from "@/components/flow/social/publish-visit-card"
import { withTenant } from "@/lib/tenant-link"

export const metadata: Metadata = { title: "Facture" }
export const dynamic = "force-dynamic"

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tenant?: string }>
}) {
  // Garde d'auth/tenant (l'accès à la facture est scopé companyId dans getInvoiceDetail).
  const ctx = await requireCompanyMember()
  const companyId = ctx.tenant.id
  const { id } = await params
  const { tenant } = await searchParams
  const numId = Number(id)
  if (!Number.isInteger(numId)) notFound()

  const data = await getInvoiceDetail(numId, companyId)
  if (!data) notFound()

  // Message Factur-X (pilotes uniquement), calculé côté serveur sur la facture
  // déjà filtrée par le tenant du membre connecté.
  const facturxNotice =
    data.invoice.status === "draft"
      ? null
      : buildFacturXNotice({
          companyId,
          invoice: data.invoice,
          items: data.items,
          originalRef: data.originalInvoice
            ? { number: data.originalInvoice.number, issueDate: data.originalInvoice.issueDate }
            : null,
        })

  return (
    <div className="space-y-6">
      <Link
        href={withTenant("/admin/factures", tenant ?? null)}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Retour aux factures
      </Link>

      {/* L127 — visite terminée : publier l'avant/après (OWNER/ADMIN, Instagram connecté). */}
      <PublishVisitCard
        companyId={companyId}
        bookingId={data.invoice.bookingId}
        canPublish={ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN"}
        tenant={tenant ?? null}
      />

      {data.invoice.status === "draft" ? (
        <InvoiceEditor invoice={data.invoice} items={data.items} originalInvoice={data.originalInvoice} />
      ) : (
        <InvoiceView
          invoice={data.invoice}
          items={data.items}
          payments={data.payments}
          events={data.events}
          creditNotes={data.creditNotes}
          creditSummary={data.creditSummary}
          originalInvoice={data.originalInvoice}
          facturxNotice={facturxNotice}
        />
      )}
    </div>
  )
}
