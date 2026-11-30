import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronLeft, Phone } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { getProspect } from "@/lib/prospection/store"
import { defaultFollowupMessage, followupStatusLabel } from "@/lib/prospection/stages"
import { isProspectTarget, TARGETS } from "@/lib/prospection/targets"
import { tipForStage } from "@/lib/prospection/conseils"
import { ProspectForm } from "@/components/admin/prospection/prospect-form"
import { TipCard } from "@/components/admin/prospection/tip-card"

export const metadata: Metadata = { title: "Prospect" }
export const dynamic = "force-dynamic"

export default async function ProspectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tenant?: string }> }) {
  const { company, companyId, ready } = await requireProspectionPage()
  const [{ id: raw }, { tenant }] = await Promise.all([params, searchParams])
  const href = (path: string) => withTenant(path, tenant ?? null)
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : 0
  // Relu chez l'entreprise de la session : l'id d'un autre tenant donne une 404.
  const p = ready && id ? await getProspect(companyId, id) : null
  if (!p) notFound()
  const kind = p.target && isProspectTarget(p.target) ? TARGETS[p.target].label : null

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={href("/admin/clients/prospects")} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Prospects pros
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{p.name}</h1>
        <p className="text-sm text-muted-foreground">{[kind, p.address].filter(Boolean).join(" · ")}</p>
        {p.phone ? (
          <a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`} className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
            <Phone className="size-4" aria-hidden="true" />
            Appeler
          </a>
        ) : null}
      </div>
      <ProspectForm
        id={p.id}
        initial={{
          name: p.name,
          target: p.target && isProspectTarget(p.target) ? p.target : "",
          contactName: p.contactName ?? "",
          phone: p.phone ?? "",
          email: p.email ?? "",
          address: p.address ?? "",
          stage: p.stage,
          note: p.note ?? "",
          nextAction: p.nextAction ?? "",
          nextActionDate: p.nextActionDate ?? "",
          followupEnabled: p.followupEnabled,
          followupDelayDays: p.followupDelayDays,
          followupMessage: p.followupMessage ?? defaultFollowupMessage(company.name),
        }}
        listHref={href("/admin/clients/prospects")}
        detailHrefBase={href("/admin/clients/prospects")}
        followupInfo={followupStatusLabel(p.followupStatus, p.followupDueAt, p.followupReason)}
      />
      <TipCard title="Conseil" text={tipForStage(p.stage, p.id)} />
    </div>
  )
}
