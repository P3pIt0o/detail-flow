import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getCompanyMemberContext } from "@/lib/admin"
import { FormationShell } from "@/components/formation/shell"
import { formatEuroCents } from "@/lib/formation/calculators"
import { loadFlowProposal } from "@/lib/formation/flow-import"
import { getFormationUser } from "@/lib/formation/session"
import { confirmFlowImportAction } from "../actions"

export const metadata: Metadata = { title: "Reprise par Flow — Formation DetailFlow", robots: { index: false } }

/** Proposition de Flow : rien n'est copié sans le bouton de confirmation. L'entreprise vient de la session (getCompanyMemberContext). */
export default async function Reprise({ searchParams }: { searchParams: Promise<{ fait?: string; erreur?: string }> }) {
  const user = await getFormationUser()
  if (!user) redirect("/formation/connexion")
  const sp = await searchParams
  // `getCompanyMemberContext` ne lève ni 404 ni redirection (entreprise archivée, aucun espace).
  const ctx = await getCompanyMemberContext()
  if (!ctx) {
    return (
      <FormationShell active={null} signedIn>
        <h1 className="text-[26px] font-extrabold tracking-tight">Reprise par Flow</h1>
        <p className="fm-muted mt-3 text-[16px]">Quand tu ouvres ton espace DetailFlow, Flow peut reprendre tes formules de la formation. Tu gardes la main : rien n&apos;est copié sans ton accord.</p>
        <Link href="/formation" className="fm-btn mt-5">Retour à la formation</Link>
      </FormationShell>
    )
  }
  const proposal = await loadFlowProposal(user.id, ctx.tenant.id)
  return (
    <FormationShell active={null} signedIn>
      <h1 className="text-[26px] font-extrabold tracking-tight">Reprise par Flow</h1>
      {sp.fait !== undefined ? (
        <p role="status" className="fm-card mt-4 p-4 text-[16px]">C&apos;est fait : {Number(sp.fait) || 0} prestation(s) ajoutée(s), masquées. Relis-les dans Mes prestations avant de les publier.</p>
      ) : null}
      {sp.erreur ? <p role="alert" className="fm-card mt-4 p-4 text-[16px]">Cette reprise n&apos;est plus disponible.</p> : null}
      {proposal ? (
        <div className="fm-card mt-4 p-5">
          <p className="fm-muted text-sm">{proposal.line}</p>
          {proposal.services.length ? (
            <ul className="mt-3 divide-y fm-line">
              {proposal.services.map((s) => (
                <li key={s.nom} className="flex min-h-12 items-center justify-between gap-3 py-2 text-[16px]">
                  <span>{s.nom}</span>
                  <span>{formatEuroCents(s.prixCents)} · {s.dureeMin} min</span>
                </li>
              ))}
            </ul>
          ) : null}
          {proposal.hourlyRateCents !== null || proposal.travelFeeCents !== null ? (
            <p className="fm-muted mt-4 text-sm">Pour mémoire, tes calculs. Ils ne sont pas copiés dans tes réglages.</p>
          ) : null}
          {proposal.hourlyRateCents !== null ? <p className="mt-1 text-[16px]">Taux horaire de référence : {formatEuroCents(proposal.hourlyRateCents)}</p> : null}
          {proposal.travelFeeCents !== null ? <p className="mt-1 text-[16px]">Frais de déplacement : {formatEuroCents(proposal.travelFeeCents)}</p> : null}
          {proposal.demarchage ? <p className="mt-3 text-[16px]">Pour mémoire, ta façon de démarcher : {proposal.demarchage}.</p> : null}
          {proposal.resume ? <p className="mt-3 text-[16px]">Tu en étais à l&apos;étape {proposal.resume.n} : {proposal.resume.title}.</p> : null}
          {proposal.services.length ? (
            <form action={confirmFlowImportAction} className="mt-4">
              <p className="mb-2 text-[16px]">Entreprise : <strong>{ctx.tenant.name}</strong></p>
              <button type="submit" className="fm-btn w-full sm:w-auto">Ajouter mes formules à mes prestations</button>
            </form>
          ) : null}
        </div>
      ) : sp.fait === undefined ? (
        <p className="fm-muted mt-4 text-[16px]">Rien à reprendre pour le moment.</p>
      ) : null}
      <Link href="/formation" className="fm-link mt-5 inline-flex min-h-12 items-center underline">Retour à la formation</Link>
    </FormationShell>
  )
}
