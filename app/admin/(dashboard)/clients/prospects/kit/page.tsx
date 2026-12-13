import type { Metadata } from "next"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { afterVisitMessage, visitScript, LEGAL_NOTICE } from "@/lib/prospection/kit"
import { APPROCHE, CONTRAT_PRO, OFFRE_PRO } from "@/lib/prospection/conseils"
import { CopyButton } from "@/components/admin/prospection/copy-button"
import { TipCard } from "@/components/admin/prospection/tip-card"
import { btnPrimary } from "@/components/admin/booking-hub/styles"

export const metadata: Metadata = { title: "Kit de démarchage" }
export const dynamic = "force-dynamic"

export default async function KitPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { company } = await requireProspectionPage()
  const { tenant } = await searchParams
  const href = (path: string) => withTenant(path, tenant ?? null)
  const texts = [visitScript(company.name), afterVisitMessage(company.name)]
  const day = Math.floor(Date.now() / 86_400_000)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={href("/admin/clients/prospects")} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Prospects pros
      </Link>
      <h1 className="text-2xl font-semibold text-foreground">Kit de démarchage</h1>

      {texts.map((t) => (
        <section key={t.key} className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold text-foreground">{t.title}</h2>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-foreground">{t.text}</pre>
          <div className="mt-3">
            <CopyButton text={t.text} />
          </div>
        </section>
      ))}

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold text-foreground">Présentation de mon offre pro (PDF)</h2>
        <p className="text-sm text-muted-foreground">Vos couleurs, vos prestations et vos prix, repris de votre catalogue.</p>
        <Link href={href("/admin/clients/prospects/kit/presentation")} className={`${btnPrimary} mt-3`}>
          Ouvrir la présentation
        </Link>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold text-foreground">Modèle d&apos;accord écrit (PDF)</h2>
        <p className="text-sm text-muted-foreground">
          Prestations, fréquence, prix, paiement tous les 15 jours, majoration en cas de retard et préavis de rupture à compléter.
        </p>
        <p className="mt-1 text-sm italic text-muted-foreground">{LEGAL_NOTICE}</p>
        <Link href={href("/admin/clients/prospects/kit/accord")} className={`${btnPrimary} mt-3`}>
          Ouvrir le modèle
        </Link>
      </section>

      <TipCard text={APPROCHE[day % APPROCHE.length]} />
      <TipCard text={OFFRE_PRO[day % OFFRE_PRO.length]} />
      <TipCard text={CONTRAT_PRO[day % CONTRAT_PRO.length]} />
    </div>
  )
}
