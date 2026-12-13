import type { Metadata } from "next"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { getKitCompany, listKitServices } from "@/lib/prospection/store"
import { LEGAL_NOTICE } from "@/lib/prospection/kit"
import { formatPrice } from "@/lib/format"
import { Printable } from "@/components/admin/prospection/printable"

export const metadata: Metadata = { title: "Modèle d'accord écrit" }
export const dynamic = "force-dynamic"

const BLANK = "…………………"

/**
 * L121 — modèle d'accord écrit avec un client pro. Prix repris du catalogue ;
 * fréquence, majoration et préavis laissés en blanc (aucun montant inventé).
 */
export default async function AgreementPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { companyId, company: tenantCompany } = await requireProspectionPage()
  const { tenant } = await searchParams
  const [company, services] = await Promise.all([getKitCompany(companyId), listKitServices(companyId)])
  const name = company?.name ?? tenantCompany.name

  return (
    <Printable backHref={withTenant("/admin/clients/prospects/kit", tenant ?? null)} backLabel="Kit de démarchage">
      <p className="text-sm italic text-slate-600">{LEGAL_NOTICE}</p>
      <h1 className="mt-2 text-2xl font-bold">Accord de prestations de préparation de véhicules</h1>

      <section className="mt-5 space-y-1">
        <p>
          <strong>Entre</strong> {name}
          {company?.address ? `, ${[company.address, company.city].filter(Boolean).join(", ")}` : ""}, ci-après « le prestataire »,
        </p>
        <p>
          <strong>et</strong> {BLANK} (raison sociale, adresse, SIRET), représentée par {BLANK}, ci-après « le client ».
        </p>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-semibold">1. Prestations</h2>
        <p>Le prestataire réalise pour le client les prestations suivantes, aux prix de son catalogue :</p>
        {services.length > 0 ? (
          <ul className="mt-1 list-disc pl-5">
            {services.map((s) => (
              <li key={s.id}>
                {s.name} : {formatPrice(s.priceCents)} par véhicule
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1">{BLANK}</p>
        )}
        <p className="mt-1">Prestations retenues pour le client : {BLANK}</p>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-semibold">2. Fréquence et volume</h2>
        <p>
          Nombre de véhicules : {BLANK} — Fréquence de passage : {BLANK} — Lieu : {BLANK}
        </p>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-semibold">3. Prix</h2>
        <p>Forfait mensuel convenu : {BLANK} € (ou prix par véhicule indiqués à l&apos;article 1).</p>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-semibold">4. Paiement</h2>
        <p>Les prestations sont facturées et payées tous les 15 jours, à réception de la facture.</p>
        <p>En cas de retard de paiement, une majoration de {BLANK} est appliquée, ainsi que l&apos;indemnité forfaitaire prévue par la loi.</p>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-semibold">5. Durée et préavis de rupture</h2>
        <p>
          Accord conclu à compter du {BLANK} pour une durée de {BLANK}. Chaque partie peut y mettre fin en respectant un préavis de {BLANK},
          par écrit (courrier ou e-mail).
        </p>
      </section>

      <section className="mt-8 grid grid-cols-2 gap-6">
        <div>
          <p className="font-semibold">Le prestataire</p>
          <p className="mt-1 text-sm">Date et signature :</p>
          <div className="mt-10 border-b border-slate-400" />
        </div>
        <div>
          <p className="font-semibold">Le client</p>
          <p className="mt-1 text-sm">Date et signature :</p>
          <div className="mt-10 border-b border-slate-400" />
        </div>
      </section>
      <p className="mt-6 text-xs text-slate-600">Conservez un exemplaire signé ou un e-mail de confirmation de l&apos;accord.</p>
    </Printable>
  )
}
