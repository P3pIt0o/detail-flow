"use client"

import Link from "next/link"
import { useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { defaultProfile, type FlowProfile } from "@/lib/flow/types"
import { setFlowHelpAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowPlan } from "./flow-plan"
import { FlowQuestionnaire } from "./flow-questionnaire"
import { FlowBadge, flowCardClass } from "./flow-ui"

/** L125 — Page /admin/flow : « Cette semaine » + réglages de Flow. */
export function FlowPageView({
  profile,
  plan,
  tenant,
  daily = null,
  dailySettings = null,
  memoryHref = null,
  practicesHref = null,
}: {
  profile: FlowProfile | null
  plan: FlowPlanAction[]
  tenant: string | null
  /** L129 — point du jour (ou carte d'activation), au-dessus de « Cette semaine ». */
  daily?: ReactNode
  /** L129 — ligne de réglage « Point du jour ». */
  dailySettings?: ReactNode
  memoryHref?: string | null
  practicesHref?: string | null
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

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <FlowBadge />
        {daily ? null : <h1 className="text-2xl font-bold tracking-tight text-foreground">Cette semaine</h1>}
      </header>

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-[1.4fr_1fr] lg:items-start lg:gap-9">
        <div className="flex min-w-0 flex-col gap-3">
          {daily ? (
            <>
              {daily}
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-foreground">Cette semaine</h2>
            </>
          ) : null}
          {profile?.answeredAt ? null : (
            <section className={cn(flowCardClass, "flex flex-col gap-2")}>
              <p className="text-base text-foreground">{getFlowPack().intro}</p>
              <button type="button" onClick={() => setEditStep(0)} className={cn(btnPrimary, "w-full sm:w-auto")}>
                Commencer (4 questions)
              </button>
            </section>
          )}
          <FlowPlan actions={plan} tenant={tenant} onAuthorize={() => setEditStep(3)} />
        </div>

        <section aria-labelledby="flow-settings" className="flex min-w-0 flex-col">
          <h2 id="flow-settings" className="text-base font-semibold text-foreground">
            Réglages de Flow
          </h2>
          {dailySettings}
          {memoryHref ? (
            <Link href={memoryHref} className={row}>
              <span className="text-base text-foreground">Ce que Flow sait de moi</span>
              <span className="flex items-center text-sm font-semibold text-primary">
                Lire
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            </Link>
          ) : null}
          {practicesHref ? (
            <Link href={practicesHref} className={row}>
              <span className="text-base text-foreground">Bonnes pratiques</span>
              <span className="flex items-center text-sm font-semibold text-primary">
                Voir
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            </Link>
          ) : null}
          <button type="button" onClick={() => setEditStep(0)} className={row}>
            <span className="text-base text-foreground">Mes réponses au questionnaire</span>
            <span className="flex items-center text-sm font-semibold text-primary">
              Modifier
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
              <span
                aria-hidden="true"
                className={cn(
                  "relative inline-block h-6 w-10 rounded-full transition-colors",
                  helpOn ? "bg-primary" : "bg-muted",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 size-5 rounded-full bg-white transition-all",
                    helpOn ? "left-[18px]" : "left-0.5",
                  )}
                />
              </span>
            </span>
          </button>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </section>
      </div>

      {editStep !== null ? (
        <FlowQuestionnaire
          initial={current}
          startStep={editStep}
          mode={profile?.answeredAt ? "edit" : "welcome"}
          onClose={() => setEditStep(null)}
          onDone={() => {
            setEditStep(null)
            router.refresh()
          }}
        />
      ) : null}
    </div>
  )
}
