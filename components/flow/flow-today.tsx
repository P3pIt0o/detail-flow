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
import { markFlowActionAction, markFlowShownAction } from "@/app/admin/(dashboard)/flow/actions"
import type { WeekDoneView } from "@/lib/flow/week-done"
import { FlowBadge, FlowIconTile, flowMeta } from "./flow-ui"

/** L151 — encadré des vraies actions des 7 derniers jours (jamais rendu s'il n'y en a aucune). */
export function WeekDoneBox({ view }: { view: WeekDoneView }) {
  return (
    <section aria-label={view.title} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">{view.title}</h2>
      <ul className="flex flex-col text-base text-foreground">
        {view.lines.map((l) => (
          <li key={l} className="min-h-8 py-1">
            {l}
          </li>
        ))}
      </ul>
    </section>
  )
}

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
  weekDone = null,
  whyToday = null,
  mark = null,
  nothingNew = null,
  tenant,
  autoOpen,
}: {
  profile: FlowProfile | null
  next: FlowPlanAction | null
  count: number
  /** L146 — les propositions suivantes du même plan (titre seul), sous « Ensuite ». */
  then?: FlowPlanAction[]
  /** L151 — « Cette semaine, Flow a travaillé pour vous » (absent si rien n'a été fait). */
  weekDone?: WeekDoneView | null
  /** L151 — « Nouveau aujourd'hui » : proposition jamais montrée en tête. */
  whyToday?: string | null
  /** L151 — type passé en tête, à mémoriser (null : assistance ou employé). */
  mark?: { type: string; event: string } | null
  /** L151 — file vide : « Rien de nouveau aujourd'hui » et la mission la plus utile. */
  nothingNew?: { line: string; mission: string | null } | null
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

  // L151 : une fois par jour et par type, le serveur note que ce type est passé en tête.
  const markType = mark?.type
  const markEvent = mark?.event
  useEffect(() => {
    if (markType !== undefined && markEvent !== undefined) void markFlowShownAction(markType, markEvent).catch(() => undefined)
  }, [markType, markEvent])

  const flowHref = withTenant("/admin/flow", tenant)
  const [laterKeys, setLaterKeys] = useState<string[]>([])
  const [, startLater] = useTransition()
  // « Plus tard » promeut tout de suite la suivante, sans attendre le rafraîchissement.
  // Sans proposition en tête (rien de nouveau), `then` n'est qu'une liste « Ensuite » : jamais promue en tête.
  const queue = (next ? [next, ...then] : []).filter((a) => !laterKeys.includes(a.key))
  const shown = queue[0] ?? null
  const rest = next ? queue.slice(1, 4) : then.slice(0, 3)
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
          {weekDone ? <WeekDoneBox view={weekDone} /> : null}
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center rounded-full bg-primary/15 px-3 py-1 font-semibold text-primary">
              Flow vous propose
            </span>
            <span className="text-muted-foreground">1 sur {remaining}</span>
          </div>
          <FlowIconTile actionKey={shown.key} className="size-14 rounded-2xl" />
          <h2 className="text-xl font-bold text-foreground text-balance">{shown.title}</h2>
          {whyToday && laterKeys.length === 0 ? <p className="text-sm font-semibold text-primary">{whyToday}</p> : null}
          <p className="text-base text-muted-foreground">{shown.why}</p>
          <FlowActionButton action={shown} tenant={tenant} onAuthorize={() => setStep(3)} className="w-full sm:w-auto sm:self-start" />
          <button type="button" onClick={() => later(shown.key)} className="min-h-11 text-center text-sm font-semibold text-muted-foreground hover:text-foreground sm:self-start">
            {getFlowPack().home.later}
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
        <>
          {weekDone ? <WeekDoneBox view={weekDone} /> : null}
          {nothingNew ? (
            <>
              <h2 className="text-lg font-bold text-foreground">{nothingNew.line}</h2>
              {nothingNew.mission ? <p className="text-base text-muted-foreground">{nothingNew.mission}</p> : null}
            </>
          ) : null}
          {rest.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {rest.map((a) => (
                <li key={a.key}>
                  <Link href={flowHref} className="flex min-h-14 items-center gap-3 py-2 text-foreground">
                    <FlowIconTile actionKey={a.key} className="size-9 rounded-lg" />
                    <span className="min-w-0 flex-1 text-base">{a.title}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          <Link href={flowHref} className="flex min-h-11 items-center gap-1 font-semibold text-primary">
            {nothingNew ? "Voir Flow" : "Vous êtes à jour · Voir Flow"}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </>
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
