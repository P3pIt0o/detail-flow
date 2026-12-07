import { redirect } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { withTenant } from "@/lib/tenant-link"

export const dynamic = "force-dynamic"

/** Réglages réservés au gérant (un employé est refusé). */
const FLOW_MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** L156 — ancienne adresse (L130) : tout est dans l'onglet « Réglages » de Flow. */
export default async function FlowAutomationsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  await requireCompanyMember(FLOW_MANAGERS)
  redirect(withTenant("/admin/flow/reglages", (await searchParams).tenant ?? null))
}
