"use client"

import Link from "next/link"
import { useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { defaultProfile, type FlowProfile } from "@/lib/flow/types"
import { setFlowHelpAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowQuestionnaire } from "./flow-questionnaire"

/**
 * L125 / L156 — « Autres réglages » de Flow, repliés sous les lignes : point du jour, mémoire, guide,
 * bonnes pratiques, questionnaire, autorisations, aide spontanée, puis `children` (point après prestation,
 * stock, astuces).
 */
export function FlowPageView({
  profile,
  children = null,
  dailySettings = null,
  memoryHref = null,
  practicesHref = null,
  guideHref = null,
  guideLabel = "",
}: {
  profile: FlowProfile | null
  children?: ReactNode
  /** L129 — ligne de réglage « Point du jour ». */
  dailySettings?: ReactNode
  memoryHref?: string | null
  practicesHref?: string | null
  /** L143 — ligne du guide du pack (même accès que « Bonnes pratiques »). */
  guideHref?: string | null
  guideLabel?: string
}) {
  const router = useRouter()
  const current = profile ?? defaultProfile()
  const [editStep, setEditStep] = useState<number | null>(null)
  const [helpOn, setHelpOn] = useState(current.helpEnabled)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function toggleHelp() {
    const next = !helpOn
    setHelpOn(next)
    setError(null)
    startTransition(async () => {
      const res = await setFlowHelpAction(next)
      if (!res.ok) {
        setHelpOn(!next)
        setError(res.error)
      } else router.refresh()
    })
  }

  const row = "flex min-h-14 w-full items-center justify-between gap-3 border-b border-border py-2 text-left last:border-b-0"
  const link = (href: string, label: string, action: string) => (
    <Link href={href} className={row}>
      <span className="text-base text-foreground">{label}</span>
      <span className="flex items-center text-sm font-semibold text-primary">
        {action}
        <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  )

  return (
    <>
      <details id="autres" className="group scroll-mt-20 border-t border-border">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          Autres réglages
          <ChevronRight className="size-5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-6 pb-4">
          <section aria-label="Autres réglages" className="flex flex-col">
            {dailySettings}
            {memoryHref ? link(memoryHref, "Ce que Flow sait de moi", "Lire") : null}
            {practicesHref ? link(practicesHref, "Bonnes pratiques", "Voir") : null}
            {guideHref ? link(guideHref, guideLabel, "Voir") : null}
            <button type="button" onClick={() => setEditStep(0)} className={row}>
              <span className="text-base text-foreground">Mes réponses au questionnaire</span>
              <span className="flex items-center text-sm font-semibold text-primary">
                {profile?.answeredAt ? "Modifier" : "Répondre"}
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            </button>
            <button type="button" onClick={() => setEditStep(3)} className={row}>
              <span className="text-base text-foreground">Ce que Flow a le droit de faire</span>
              <span className="flex items-center text-sm font-semibold text-primary">
                Modifier
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            </button>
            <button type="button" role="switch" aria-checked={helpOn} disabled={pending} onClick={toggleHelp} className={row}>
              <span className="text-base text-foreground">Flow propose son aide de lui-même</span>
              <span className="flex items-center gap-2 text-sm font-semibold text-primary">
                {helpOn ? "Activée" : "Désactivée"}
                <span aria-hidden="true" className={cn("relative inline-block h-6 w-10 rounded-full transition-colors", helpOn ? "bg-primary" : "bg-muted")}>
                  <span className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", helpOn ? "left-[18px]" : "left-0.5")} />
                </span>
              </span>
            </button>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </section>
          {children}
        </div>
      </details>

      {editStep !== null ? (
        <FlowQuestionnaire
          initial={current}
          startStep={editStep}
          mode="edit"
          onClose={() => setEditStep(null)}
          onDone={() => {
            setEditStep(null)
            router.refresh()
          }}
        />
      ) : null}
    </>
  )
}
