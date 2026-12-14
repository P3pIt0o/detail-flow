import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { Calculator } from "@/components/formation/calculators"
import { Checks } from "@/components/formation/checks"
import { FormationShell } from "@/components/formation/shell"
import { TOOLS, getChecklist } from "@/lib/formation/content"
import { getFormationUser } from "@/lib/formation/session"
import { getAnswers, listChecks } from "@/lib/formation/store"
import type { CalculatorId } from "@/lib/formation/types"

export const metadata: Metadata = { title: "Outil — Formation DetailFlow", robots: { index: false } }

export default async function OutilPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const tool = TOOLS.find((t) => t.id === id)
  if (!tool || !tool.ready) notFound()
  const user = await getFormationUser()
  if (!user) redirect("/formation/connexion")
  const checklist = tool.kind === "checklist" ? getChecklist(tool.id) : null
  const prefix = `outil:${tool.id}/`
  const initial = checklist ? [...(await listChecks(user.id))].filter((c) => c.startsWith(prefix)).map((c) => c.slice(prefix.length)) : []
  const answers = tool.kind === "calculateur" ? await getAnswers(user.id) : {}
  return (
    <FormationShell active="outils" signedIn>
      <h1 className="text-[28px] font-extrabold tracking-tight">{tool.title}</h1>
      <p className="fm-muted mt-1 text-[16px]">{tool.summary}</p>
      <div className="mt-5 max-w-xl">
        {tool.kind === "calculateur" ? <Calculator id={tool.id as CalculatorId} signedIn answers={answers} /> : null}
        {checklist ? (
          <div className="fm-card px-4">
            <p className="fm-muted pt-3 text-sm">{checklist.intro}</p>
            <Checks stepKey={`outil:${checklist.id}`} items={checklist.items} initial={initial} signedIn />
            <p className="fm-muted pb-3 text-sm print:hidden">Pour imprimer cette liste, utilise la fonction Imprimer de ton navigateur.</p>
          </div>
        ) : null}
      </div>
    </FormationShell>
  )
}
