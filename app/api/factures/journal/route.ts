import { requireCompanyMember } from "@/lib/admin"
import { exportPaymentJournal } from "@/lib/invoice/payment-journal"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** L107 — archive du journal des encaissements (propriétaire et administrateurs). */
export async function GET() {
  const { tenant } = await requireCompanyMember(["OWNER", "ADMIN"])
  const csv = await exportPaymentJournal(tenant.id)
  const filename = `journal-encaissements-${new Date().toISOString().slice(0, 10)}.csv`
  // BOM : accents lisibles à l'ouverture dans un tableur.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
