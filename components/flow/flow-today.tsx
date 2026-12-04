"use client"

import Link from "next/link"
import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { defaultProfile, type FlowProfile } from "@/lib/flow/types"
import { FlowActionButton } from "./flow-plan"
import { FlowQuestionnaire } from "./flow-questionnaire"
import { markFlowActionAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowBadge, FlowIconTile, flowMeta } from "./flow-ui"

/** Une seule ouverture automatique du questionnaire par appareil. */
export const FLOW_WELCOME_KEY = "flow_welcome_seen_v1"

/**
 * L125 — Bloc Flow en haut d'« Aujourd'hui » : une phrase, la prochaine action,
 * « Voir tout ». Sans réponses : invitation au questionnaire, ouvert
 * automatiquement une fois par appareil (jamais pour un super-admin en assistance).
 */
export function FlowToday({
  profile,
  next,
  count,
  then = [],
  tenant,
  autoOpen,
}: {
  profile: FlowProfile | null
  next: FlowPlanAction | null
  count: number
  /** L146 — les propositions suivantes du même plan (titre seul), sous « Ensuite ». */
  then?: FlowPlanAction[]
  tenant: string | null
  autoOpen: boolean
}) {
  const router = useRouter()
  const answered = Boolean(profile?.answeredAt)
  const [step, setStep] = useState<number | null>(null)

  useEffect(() => {
    if (answered || !autoOpen) return
    try {
      if (localStorage.getItem(FLOW_WELCOME_KEY) === "1") return
      localStorage.setItem(FLOW_WELCOME_KEY, "1")
    } catch {
      return
    }
    setStep(0)
  }, [answered, autoOpen])

  const flowHref = withTenant("/admin/flow", tenant)
  const [laterKeys, setLaterKeys] = useState<string[]>([])
  const [, startLater] = useTransition()
  // « Plus tard » promeut tout de suite la suivante, sans attendre le rafraîchissement.
  const queue = [...(next ? [next] : []), ...then].filter((a) => !laterKeys.includes(a.key))
  const shown = queue[0] ?? null
  const rest = queue.slice(1, 4)
  const remaining = Math.max(count - laterKeys.length, 1)

  function later(key: string) {
    setLaterKeys((l) => [...l, key])
    startLater(async () => {
      const res = await markFlowActionAction(key as FlowPlanAction["key"], "later")
      if (!res.ok) setLaterKeys((l) => l.filter((k) => k !== key))
      else router.refresh()
    })
  }

  return (
    <section aria-label="Flow" className="flow-in flex flex-col gap-3">
      {!answered || !shown ? <FlowBadge /> : null}
      {!answered ? (
        <>
          <p className="text-base text-foreground">{getFlowPack().intro}</p>
          <button type="button" onClick={() => setStep(0)} className={cn(btnPrimary, "w-full sm:w-auto")}>
            Commencer (4 questions)
          </button>
        </>
      ) : shown ? (
        <>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center rounded-full bg-primary/15 px-3 py-1 font-semibold text-primary">
              Flow vous propose
            </span>
            <span className="text-muted-foreground">1 sur {remaining}</span>
          </div>
          <FlowIconTile actionKey={shown.key} className="size-14 rounded-2xl" />
          <h2 className="text-xl font-bold text-foreground text-balance">{shown.title}</h2>
          <p className="text-base text-muted-foreground">{shown.why}</p>
          <FlowActionButton action={shown} tenant={tenant} onAuthorize={() => setStep(3)} className="w-full sm:w-auto sm:self-start" />
          <button type="button" onClick={() => later(shown.key)} className="min-h-11 text-center text-sm font-semibold text-muted-foreground hover:text-foreground sm:self-start">
            Plus tard
          </button>
          {rest.length > 0 ? (
            <div className="mt-2 flex flex-col">
              <h3 className="text-sm font-semibold text-muted-foreground">Ensuite</h3>
              <ul className="flex flex-col divide-y divide-border">
                {rest.map((a) => (
                  <li key={a.key}>
                    <Link href={flowHref} className="flex min-h-14 items-center gap-3 py-2 text-foreground">
                      <FlowIconTile actionKey={a.key} className="size-9 rounded-lg" />
                      <span className="min-w-0 flex-1 text-base" title={flowMeta(a.key).category}>
                        {a.title}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Link href={flowHref} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
            Voir tout ({remaining})
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </>
      ) : (
        <Link href={flowHref} className="flex min-h-11 items-center gap-1 font-semibold text-primary">
          Vous êtes à jour · Voir Flow
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}

      {step !== null ? (
        <FlowQuestionnaire
          initial={profile ?? defaultProfile()}
          startStep={step}
          mode={answered ? "edit" : "welcome"}
          onClose={() => setStep(null)}
          onDone={() => {
            setStep(null)
            if (answered) router.refresh()
            else router.push(flowHref)
          }}
        />
      ) : null}
    </section>
  )
}
