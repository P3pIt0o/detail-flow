import type { Metadata } from "next"
import Link from "next/link"
import { FileText } from "lucide-react"
import { requireAdmin } from "@/lib/admin"
import { getInvoiceList } from "@/lib/invoice/queries"
import { invoiceStatusMeta } from "@/lib/invoice/calc"
import { formatMoney, formatDateShort } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Factures" }
export const dynamic = "force-dynamic"

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string }>
}) {
  await requireAdmin()
  const { tenant } = await searchParams
  const invoices = await getInvoiceList()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Factures</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Générez et suivez vos factures depuis les réservations terminées.
        </p>
      </div>

      {invoices.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/50 px-4 py-16 text-center">
          <FileText className="h-10 w-10 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium text-foreground">Aucune facture pour le moment.</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Ouvrez une réservation terminée puis touchez « Générer la facture ».
          </p>
          <Link
            href={withTenant("/admin/reservations", tenant ?? null)}
            className={cn(buttonVariants(), "mt-5 h-11")}
          >
            Voir mes réservations
          </Link>
        </div>
      ) : (
        <>
          {/* Téléphone : une carte par facture ; toucher la carte ouvre la facture. */}
          <div className="space-y-2 md:hidden">
            {invoices.map((inv) => {
              const meta = invoiceStatusMeta(inv.status)
              return (
                <Link
                  key={inv.id}
                  href={withTenant(`/admin/factures/${inv.id}`, tenant ?? null)}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{inv.customerName}</p>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-mono">{inv.number ?? "Brouillon"}</span>
                      {" · "}
                      {inv.issueDate ? formatDateShort(inv.issueDate) : formatDateShort(inv.createdAt)}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-sm font-medium ${meta.className}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                      {inv.documentType === "credit_note" && (
                        <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-sm font-medium text-amber-700 dark:text-amber-400">
                          Avoir
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-foreground">{formatMoney(inv.totalCents, inv.currencyCode)}</p>
                    {inv.balanceCents > 0 ? (
                      <p className="text-sm text-primary">
                        Reste dû : {formatMoney(inv.balanceCents, inv.currencyCode)}
                      </p>
                    ) : null}
                  </div>
                </Link>
              )
            })}
          </div>

          {/* Ordinateur : le tableau, mêmes colonnes qu'avant. */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-sm text-muted-foreground">
                <th className="px-4 py-3 font-medium">Numéro</th>
                <th className="px-4 py-3 font-medium">Client</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Statut</th>
                <th className="px-4 py-3 text-right font-medium">Total TTC</th>
                <th className="px-4 py-3 text-right font-medium">Reste dû</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const meta = invoiceStatusMeta(inv.status)
                return (
                  <tr key={inv.id} className="border-b border-border last:border-0 hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link
                          href={withTenant(`/admin/factures/${inv.id}`, tenant ?? null)}
                          className="inline-flex min-h-11 items-center font-mono font-medium text-primary hover:underline"
                        >
                          {inv.number ?? "Brouillon"}
                        </Link>
                        {inv.documentType === "credit_note" && (
                          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-sm font-medium text-amber-700 dark:text-amber-400">
                            Avoir
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-foreground">{inv.customerName}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {inv.issueDate ? formatDateShort(inv.issueDate) : formatDateShort(inv.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-sm font-medium ${meta.className}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-foreground">
                      {formatMoney(inv.totalCents, inv.currencyCode)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {inv.balanceCents > 0 ? (
                        <span className="font-medium text-primary">{formatMoney(inv.balanceCents, inv.currencyCode)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  )
}
