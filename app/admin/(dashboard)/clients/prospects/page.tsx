import type { Metadata } from "next"
import Link from "next/link"
import { Download, Plus, Search } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { listProspects, type ProspectRow } from "@/lib/prospection/store"
import { PROSPECT_STAGES, STAGE_LABELS, isProspectStage, type ProspectStage } from "@/lib/prospection/stages"
import { TARGETS, isProspectTarget } from "@/lib/prospection/targets"
import { ClientsTabs } from "@/components/admin/prospection/clients-tabs"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Prospects pros" }
export const dynamic = "force-dynamic"

function nextLine(p: ProspectRow): string | null {
  if (p.nextAction || p.nextActionDate) {
    const d = p.nextActionDate ? new Date(`${p.nextActionDate}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : null
    return [p.nextAction, d].filter(Boolean).join(" · ")
  }
  if (p.followupStatus === "pending" && p.followupDueAt) {
    return `Relance le ${p.followupDueAt.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" })}`
  }
  return null
}

function Card({ p, href }: { p: ProspectRow; href: string }) {
  const kind = p.target && isProspectTarget(p.target) ? TARGETS[p.target].label : null
  const line = nextLine(p)
  return (
    <Link href={href} className="block rounded-xl border border-border bg-card p-3 hover:border-primary">
      <span className="block font-semibold text-foreground">{p.name}</span>
      <span className="block text-sm text-muted-foreground">{[kind, STAGE_LABELS[p.stage], line].filter(Boolean).join(" · ")}</span>
    </Link>
  )
}

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ tenant?: string; etape?: string }> }) {
  const { companyId, ready } = await requireProspectionPage()
  const { tenant, etape } = await searchParams
  const href = (path: string) => withTenant(path, tenant ?? null)
  const filter: ProspectStage | null = isProspectStage(etape) ? etape : null
  const all = ready ? await listProspects(companyId) : []
  const count = (s: ProspectStage) => all.filter((p) => p.stage === s).length
  const shown = filter ? all.filter((p) => p.stage === filter) : all
  const chip = (on: boolean) =>
    cn(
      "inline-flex min-h-10 items-center rounded-full border px-3 text-sm",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-primary",
    )

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Clients</h1>
        <p className="text-sm text-muted-foreground">Trouvez des pros autour de vous et suivez chaque contact, étape par étape.</p>
      </div>
      <ClientsTabs active="prospects" clientsHref={href("/admin/clients")} prospectsHref={href("/admin/clients/prospects")} />

      {!ready ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">La prospection pro est indisponible pour le moment.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Link href={href("/admin/clients/prospects/trouver")} className={btnPrimary}>
              <Search className="size-4" aria-hidden="true" />
              Trouver des pros près de chez moi
            </Link>
            <Link href={href("/admin/clients/prospects/nouveau")} className={btnOutline}>
              <Plus className="size-4" aria-hidden="true" />
              Ajouter à la main
            </Link>
            <Link href={href("/admin/clients/prospects/kit")} className={btnOutline}>
              Kit de démarchage
            </Link>
            <Link href={href("/admin/clients/prospects/calculateur")} className={btnOutline}>
              Prix pour une flotte
            </Link>
          </div>

          {all.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Aucun prospect pour l&apos;instant. Commencez par chercher des garages ou des loueurs autour de vous.
            </p>
          ) : (
            <>
              {/* Téléphone : filtre par étape puis liste. */}
              <div className="flex flex-wrap gap-1 lg:hidden">
                <Link href={href("/admin/clients/prospects")} className={chip(filter === null)}>
                  Tous
                </Link>
                {PROSPECT_STAGES.map((s) => (
                  <Link key={s} href={href(`/admin/clients/prospects?etape=${s}`)} className={chip(filter === s)}>
                    {STAGE_LABELS[s]}
                    {count(s) > 0 ? ` ${count(s)}` : ""}
                  </Link>
                ))}
              </div>
              <ul className="flex flex-col gap-2 lg:hidden">
                {shown.map((p) => (
                  <li key={p.id}>
                    <Card p={p} href={href(`/admin/clients/prospects/${p.id}`)} />
                  </li>
                ))}
              </ul>

              {/* Ordinateur : les 5 étapes en colonnes. */}
              <div className="hidden gap-3 lg:grid lg:grid-cols-5">
                {PROSPECT_STAGES.map((s) => (
                  <section key={s} aria-label={STAGE_LABELS[s]} className="min-w-0">
                    <h2 className="mb-2 text-sm font-semibold text-foreground">
                      {STAGE_LABELS[s]} <span className="text-muted-foreground">{count(s) || ""}</span>
                    </h2>
                    <ul className="flex flex-col gap-2">
                      {all
                        .filter((p) => p.stage === s)
                        .map((p) => (
                          <li key={p.id}>
                            <Card p={p} href={href(`/admin/clients/prospects/${p.id}`)} />
                          </li>
                        ))}
                    </ul>
                  </section>
                ))}
              </div>

              <a href={href("/api/prospects/export")}className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
                <Download className="size-4" aria-hidden="true" />
                Exporter ma liste (tableur)
              </a>
            </>
          )}
        </>
      )}
    </div>
  )
}
