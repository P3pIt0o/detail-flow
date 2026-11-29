"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { defaultProfile, type FlowProfile } from "@/lib/flow/types"
import { FlowActionButton } from "./flow-plan"
import { FlowQuestionnaire } from "./flow-questionnaire"
import { FlowBadge, flowCardClass } from "./flow-ui"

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
  tenant,
  autoOpen,
}: {
  profile: FlowProfile | null
  next: FlowPlanAction | null
  count: number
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

  return (
    <section aria-label="Flow" className={cn(flowCardClass, "flex flex-col gap-2")}>
      <FlowBadge />
      {!answered ? (
        <>
          <p className="text-base text-foreground">{getFlowPack().intro}</p>
          <button type="button" onClick={() => setStep(0)} className={cn(btnPrimary, "w-full sm:w-auto")}>
            Commencer (4 questions)
          </button>
        </>
      ) : next ? (
        <>
          <p className="text-base text-foreground text-balance">
            {next.title}. <span className="text-muted-foreground">{next.why}</span>
          </p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 sm:gap-2">
            <FlowActionButton action={next} tenant={tenant} onAuthorize={() => setStep(3)} className="w-full" />
            <Link href={flowHref} className={cn(btnOutline, "hidden w-full sm:inline-flex")}>
              Voir tout ({count})
            </Link>
            <Link href={flowHref} className="flex min-h-11 items-center justify-center gap-1 font-semibold text-primary sm:hidden">
              Voir tout ({count})
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </>
      ) : (
        <Link href={flowHref} className="flex min-h-11 items-center gap-1 font-semibold text-primary">
          Tout est fait pour cette semaine · Voir Flow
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
