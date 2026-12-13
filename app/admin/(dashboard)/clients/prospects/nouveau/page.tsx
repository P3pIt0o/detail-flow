import type { Metadata } from "next"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { defaultFollowupMessage, FOLLOWUP_DEFAULT_DAYS } from "@/lib/prospection/stages"
import { ProspectForm } from "@/components/admin/prospection/prospect-form"
import { TipCard } from "@/components/admin/prospection/tip-card"
import { tipForStage } from "@/lib/prospection/conseils"

export const metadata: Metadata = { title: "Ajouter un prospect" }
export const dynamic = "force-dynamic"

export default async function NewProspectPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { company, ready } = await requireProspectionPage()
  const { tenant } = await searchParams
  const href = (path: string) => withTenant(path, tenant ?? null)
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={href("/admin/clients/prospects")} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Prospects pros
      </Link>
      <h1 className="text-2xl font-semibold text-foreground">Ajouter un prospect</h1>
      {!ready ? (
        <p className="text-sm text-muted-foreground">La prospection pro est indisponible pour le moment.</p>
      ) : (
        <>
          <ProspectForm
            initial={{
              name: "",
              target: "",
              contactName: "",
              phone: "",
              email: "",
              address: "",
              stage: "to_contact",
              note: "",
              nextAction: "",
              nextActionDate: "",
              followupEnabled: false,
              followupDelayDays: FOLLOWUP_DEFAULT_DAYS,
              followupMessage: defaultFollowupMessage(company.name),
            }}
            listHref={href("/admin/clients/prospects")}
            detailHrefBase={href("/admin/clients/prospects")}
          />
          <TipCard text={tipForStage("to_contact")} />
        </>
      )}
    </div>
  )
}
