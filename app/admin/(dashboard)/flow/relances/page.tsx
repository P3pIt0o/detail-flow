import { redirect } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { withTenant } from "@/lib/tenant-link"

export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** L156 — ancienne adresse (L91) : les relances sont des lignes de l'onglet « Réglages » de Flow. */
export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  await requireCompanyMember(MANAGERS)
  redirect(withTenant("/admin/flow/reglages", (await searchParams).tenant ?? null))
}
