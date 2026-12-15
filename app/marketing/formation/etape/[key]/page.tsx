import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Calculator } from "@/components/formation/calculators"
import { AnswerForm } from "@/components/formation/answer-form"
import { Checks } from "@/components/formation/checks"
import { FormationShell } from "@/components/formation/shell"
import { getCompanyMemberContext } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadFlowProposal } from "@/lib/formation/flow-import"
import { STEPS, getChecklist, getStep } from "@/lib/formation/content"
import { isPathUnlocked, stepNumber } from "@/lib/formation/progress"
import { stepMetadata, stepPath } from "@/lib/formation/seo"
import { getFormationUser } from "@/lib/formation/session"
import { getAnswers, listChecks, listDoneSteps } from "@/lib/formation/store"
import { CompleteStep } from "@/components/formation/complete-step"
import { reopenStepAction } from "../../actions"

export function generateStaticParams() {
  return STEPS.map((s) => ({ key: s.key }))
}

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const step = getStep((await params).key)
  return step ? stepMetadata(step) : {}
}

export default async function EtapePage({ params }: { params: Promise<{ key: string }> }) {
  const step = getStep((await params).key)
  if (!step) notFound()
  const user = await getFormationUser()

  // Version publique (référencement) : titre + introduction seulement ; le détail est derrière la connexion.
  if (!user) {
    return (
      <FormationShell active={null} signedIn={false}>
        <p className="fm-muted text-sm">Formation DetailFlow · {step.minutes} min de lecture</p>
        <h1 className="mt-1 text-[28px] font-extrabold leading-tight tracking-tight lg:text-4xl">{step.title}</h1>
        <p className="mt-3 max-w-2xl text-[17px] leading-relaxed">{step.intro}</p>
        <div className="fm-card mt-6 max-w-2xl p-5">
          <p className="text-[16px] font-semibold">La méthode, l&apos;outil et la liste de cases sont réservés aux inscrits.</p>
          <p className="fm-muted mt-1 text-[15px]">C&apos;est gratuit : un prénom, un e-mail, un lien de connexion.</p>
          <Link href="/formation/connexion" className="fm-btn mt-4 w-full sm:w-auto">Ouvrir l&apos;étape gratuitement</Link>
        </div>
      </FormationShell>
    )
  }

  const [done, answers, checks] = await Promise.all([listDoneSteps(user.id), getAnswers(user.id), listChecks(user.id)])
  const open = isPathUnlocked(step.path, done)
  if (!open) {
    return (
      <FormationShell active="parcours" signedIn done={done}>
        <h1 className="text-[26px] font-extrabold tracking-tight">{step.title}</h1>
        <p className="fm-muted mt-3 text-[16px]">Cette étape s&apos;ouvre à la fin du parcours précédent.</p>
        <Link href="/formation/parcours" className="fm-btn mt-5">Voir les parcours</Link>
      </FormationShell>
    )
  }

  // Flow : une seule ligne discrète, pour un membre d'entreprise (entreprise lue dans la session).
  const ctx = await getCompanyMemberContext()
  const proposal = ctx ? await loadFlowProposal(user.id, ctx.tenant.id) : null
  // Lien « Trouver des prospects » : mêmes conditions que la page Prospects (qui les contrôle aussi).
  const prospects =
    !!ctx && step.key === "premiers-clients" && showFlow({ customSiteKey: ctx.tenant.customSiteKey ?? null }) && (await canUseFeature(ctx.tenant.id, "flow"))
  const num = stepNumber(step.key)!
  const idx = STEPS.findIndex((s) => s.key === step.key)
  const following = STEPS[idx + 1]
  const nextHref = following ? stepPath(following.key) : "/formation"
  const isDone = done.has(step.key)
  const checklist = step.outil.kind === "checklist" ? getChecklist(step.outil.id) : null
  const myChecks = [...checks].filter((c) => c.startsWith(`${step.key}/`)).map((c) => c.slice(step.key.length + 1))

  return (
    <FormationShell active="parcours" signedIn done={done}>
      <p className="fm-muted text-sm">Étape {num.n} sur {num.total}{step.jour ? ` · vers le jour ${step.jour}` : ""} · {step.minutes} min de lecture</p>
      <h1 className="mt-1 text-[28px] font-extrabold leading-tight tracking-tight lg:text-4xl">{step.title}</h1>
      {/* Une seule ligne de Flow par écran : l'étape « premier client » a la sienne. */}
      {proposal && step.key !== "premiers-clients" ? (
        <Link href="/formation/reprise" className="fm-link fm-muted mt-2 inline-flex min-h-12 items-center text-sm underline">
          {proposal.line}
        </Link>
      ) : null}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <article className="flex flex-col gap-6 text-[16px] leading-relaxed">
          <section aria-labelledby="s-sauras">
            <h2 id="s-sauras" className="text-lg font-bold">Ce que tu sauras faire</h2>
            <p className="mt-1">{step.sauras}</p>
          </section>
          <section aria-labelledby="s-probleme">
            <h2 id="s-probleme" className="text-lg font-bold">Le problème</h2>
            <p className="mt-1">{step.probleme}</p>
          </section>
          <section aria-labelledby="s-methode">
            <h2 id="s-methode" className="text-lg font-bold">La méthode</h2>
            <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5">
              {step.methode.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ol>
          </section>
          {step.sources?.length ? (
            <section aria-labelledby="s-sources">
              <h2 id="s-sources" className="text-lg font-bold">Sources officielles</h2>
              <p className="fm-muted text-sm">Vérifiées le 11/12/2026. Les règles changent : vérifie sur le site avant de décider.</p>
              <ul className="mt-2 flex flex-col gap-1">
                {step.sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="fm-link inline-flex min-h-12 items-center underline" style={{ color: "var(--fm-blue)" }}>{s.label}</a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>

        {/* Téléphone, étape « premier client » : la question vient juste sous le titre, avant la lecture. */}
        <div className={`flex flex-col gap-6${step.key === "premiers-clients" ? " order-first lg:order-none" : ""}`}>
          <section aria-labelledby="s-outil">
            <h2 id="s-outil" className="mb-2 text-lg font-bold">L&apos;outil</h2>
            {step.outil.kind === "calculateur" ? <Calculator id={step.outil.id} signedIn answers={answers} /> : null}
            {step.outil.kind === "texte" ? <p className="fm-muted mb-3 text-[15px]">{step.outil.text}</p> : null}
            {checklist ? (
              <div className="fm-card px-4">
                <p className="fm-muted pt-3 text-sm">{checklist.intro}</p>
                <Checks stepKey={`outil:${checklist.id}`} items={checklist.items} initial={[...checks].filter((c) => c.startsWith(`outil:${checklist.id}/`)).map((c) => c.slice(`outil:${checklist.id}/`.length))} signedIn />
              </div>
            ) : null}
            <div className="mt-3"><AnswerForm stepKey={step.key} answers={answers} prospects={prospects} /></div>
          </section>

          <section aria-labelledby="s-preuve">
            <h2 id="s-preuve" className="text-lg font-bold">La preuve que c&apos;est fait</h2>
            <p className="mt-1 text-[16px]">{step.preuve}</p>
            <div className="fm-card mt-3 px-4">
              <Checks stepKey={step.key} items={step.checks} initial={myChecks} signedIn />
            </div>
          </section>

          {step.daf ? (
            <section aria-labelledby="s-daf" className="fm-card p-4">
              <h2 id="s-daf" className="text-base font-bold">Le faire dans DetailFlow</h2>
              <p className="fm-muted mt-1 text-[15px]">{step.daf.text}</p>
              <Link href={step.daf.href} className="fm-link mt-2 inline-flex min-h-12 items-center text-[15px] font-semibold underline" style={{ color: "var(--fm-blue)" }}>{step.daf.label}</Link>
              <p className="fm-muted text-[15px]">
                Pas encore d&apos;espace ?{" "}
                <Link href="/demarrer" className="fm-link inline-flex min-h-12 items-center underline">Crée-le gratuitement.</Link>
              </p>
            </section>
          ) : null}
        </div>
      </div>

      <div className="fm-sticky-cta mt-8 py-3" style={{ background: "linear-gradient(transparent, var(--fm-bg) 30%)" }}>
        <CompleteStep key={step.key} stepKey={step.key} nextHref={nextHref} label={following ? "Étape suivante" : "Terminer"} />
        {isDone ? (
          <form action={reopenStepAction.bind(null, step.key)} className="mt-2">
            <button type="submit" className="fm-link fm-muted min-h-12 text-sm underline">Marquer comme pas faite</button>
          </form>
        ) : null}
      </div>
    </FormationShell>
  )
}
