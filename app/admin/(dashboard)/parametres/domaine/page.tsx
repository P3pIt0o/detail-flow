import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getBookingDistributionMode } from "@/lib/company/booking-distribution"
import { withTenant } from "@/lib/tenant-link"
import { customDomainsEnabled, dnsRecordsFor, graceEndsAt } from "@/lib/custom-domains/shared"
import { getCompanyDomain, type CompanyDomainRow } from "@/lib/custom-domains/store"
import { DomainSettings, type DomainView } from "@/components/admin/settings/domain-settings"

export const metadata: Metadata = { title: "Mon domaine" }

/**
 * L92 — écran « Mon domaine ». Interrupteur coupé => 404 (aucune requête).
 * Propriétaire ou administrateur uniquement ; masqué pour les sites sur mesure
 * et le mode « widget seul ».
 */
export default async function DomainePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  if (!customDomainsEnabled()) notFound()
  const { tenant } = await requireCompanyMember(["OWNER", "ADMIN"])
  const { tenant: tenantParam } = await searchParams
  const back = withTenant("/admin/parametres", tenantParam ?? null)
  if (tenant.customSiteKey?.trim()) redirect(back)
  if ((await getBookingDistributionMode(tenant.id)) === "widget") redirect(back)

  const hasRight = await canUseFeature(tenant.id, "custom_domain")
  let row: CompanyDomainRow | null = null
  let unavailable = false
  try {
    row = await getCompanyDomain(tenant.id)
  } catch {
    unavailable = true
  }

  const view: DomainView = unavailable
    ? { kind: "unavailable" }
    : row && row.status !== "DETACHED"
      ? {
          kind: row.status === "ACTIVE" ? "active" : "pending",
          domain: row.domain,
          records: dnsRecordsFor(row.domain, row.verificationToken),
          lastCheckError: row.lastCheckError,
          checked: Boolean(row.lastCheckedAt),
          graceEndsAt:
            row.status === "ACTIVE" && row.entitlementLostAt
              ? graceEndsAt(row.entitlementLostAt).toLocaleDateString("fr-FR", { timeZone: tenant.timezone })
              : null,
        }
      : hasRight
        ? { kind: "empty" }
        : { kind: "locked" }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-3">
        <Link
          href={back}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Retour aux paramètres
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-balance text-foreground">Mon domaine</h1>
      </div>
      <DomainSettings view={view} canVerify={hasRight} />
    </div>
  )
}
