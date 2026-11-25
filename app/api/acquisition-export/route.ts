import { NextResponse } from "next/server"
import { bearerFrom, verifyAcquisitionToken } from "@/lib/super-admin/acquisition-token"
import { loadTenantFacts } from "@/lib/super-admin/acquisition-queries"
import { buildReport } from "@/lib/super-admin/acquisition"

export const dynamic = "force-dynamic"

/** L65 — export JSON en lecture seule, protégé par ACQUISITION_EXPORT_TOKEN (Bearer). */
export async function GET(req: Request) {
  const ok = verifyAcquisitionToken(bearerFrom(req.headers.get("authorization")), process.env.ACQUISITION_EXPORT_TOKEN)
  if (!ok) return NextResponse.json({ error: "Non autorisé" }, { status: 401, headers: { "Cache-Control": "no-store" } })

  const facts = await loadTenantFacts()
  return NextResponse.json(buildReport(facts, new Date()), { headers: { "Cache-Control": "no-store" } })
}
