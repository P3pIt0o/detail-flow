import type { Metadata } from "next"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { getKitCompany, listKitServices } from "@/lib/prospection/store"
import { safeBrandColor } from "@/lib/prospection/kit"
import { formatPrice } from "@/lib/format"
import { Printable } from "@/components/admin/prospection/printable"

export const metadata: Metadata = { title: "Présentation de mon offre pro" }
export const dynamic = "force-dynamic"

/** L121 — présentation de l'offre pro du detailer : ses couleurs, ses prestations, ses prix (catalogue). */
export default async function PresentationPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { companyId, company: tenantCompany } = await requireProspectionPage()
  const { tenant } = await searchParams
  const [company, services] = await Promise.all([getKitCompany(companyId), listKitServices(companyId)])
  const name = company?.name ?? tenantCompany.name
  const color = safeBrandColor(company?.brandPrimary)
  const contact = [company?.phone, company?.email, [company?.address, company?.city].filter(Boolean).join(", ")].filter(Boolean)

  return (
    <Printable backHref={withTenant("/admin/clients/prospects/kit", tenant ?? null)} backLabel="Kit de démarchage">
      <header style={{ borderBottom: `4px solid ${color}` }} className="pb-4">
        <h1 className="text-3xl font-bold" style={{ color }}>
          {name}
        </h1>
        <p className="mt-1 text-lg">Préparation et entretien de vos véhicules professionnels</p>
      </header>

      <section className="mt-6">
        <h2 className="text-xl font-semibold" style={{ color }}>
          Ce que je vous propose
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Une préparation complète de chaque véhicule : nettoyage, contrôle des niveaux et de la pression des pneus.</li>
          <li>De la réactivité quand un véhicule doit être prêt rapidement.</li>
          <li>Un forfait mensuel selon votre nombre de véhicules et la fréquence de passage.</li>
          <li>Un accord écrit simple : prestations, prix, fréquence et conditions de paiement.</li>
        </ul>
      </section>

      <section className="mt-6">
        <h2 className="text-xl font-semibold" style={{ color }}>
          Mes prestations
        </h2>
        {services.length === 0 ? (
          <p className="mt-2 text-slate-600">Ajoutez vos prestations dans votre catalogue pour les voir apparaître ici.</p>
        ) : (
          <table className="mt-2 w-full border-collapse text-left">
            <thead>
              <tr style={{ borderBottom: `2px solid ${color}` }}>
                <th className="py-2 pr-3 font-semibold">Prestation</th>
                <th className="py-2 text-right font-semibold">Prix</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id} className="border-b border-slate-200 align-top">
                  <td className="py-2 pr-3">
                    <span className="font-medium">{s.name}</span>
                    {s.description ? <span className="block text-sm text-slate-600">{s.description}</span> : null}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatPrice(s.priceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-sm text-slate-600">Prix de mon catalogue. Forfait mensuel sur devis selon le nombre de véhicules.</p>
      </section>

      {contact.length > 0 ? (
        <footer className="mt-8 border-t border-slate-200 pt-4">
          <p className="font-semibold">Me contacter</p>
          {contact.map((c) => (
            <p key={c as string}>{c}</p>
          ))}
        </footer>
      ) : null}
    </Printable>
  )
}
