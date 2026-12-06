"use client"

import Link from "next/link"
import { useEffect, useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowHomeItem } from "@/lib/flow/home"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { defaultProfile, type FlowProfile } from "@/lib/flow/types"
import { markFlowShownAction, setFlowHelpAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowHomeActions, FlowIdeas } from "./flow-home"
import { FlowIntro } from "./flow-intro"
import { FlowQuestionnaire } from "./flow-questionnaire"
import { flowCardClass } from "./flow-ui"

/**
 * L125 / L132 — Page /admin/flow : actions du jour (3 max), puis `children` (point après
 * prestation, journal), puis « Réglages de Flow » replié : reste du plan de la semaine,
 * questionnaire, autorisations, aide, et `settings` (réglages L128 / L130 / L127).
 * `locked` : plan de la semaine indisponible (formule, migration) → message à la place.
 */
export function FlowPageView({
  profile,
  plan,
  tenant,
  items = [],
  locked = null,
  settings = null,
  children = null,
  daily = null,
  dailySettings = null,
  memoryHref = null,
  practicesHref = null,
  intro = null,
  offer = null,
  canSnooze = true,
  guideHref = null,
  guideLabel = "",
  ideas = [],
  todoTitle = "",
  nothingNew = null,
  mark = null,
  settingsHref = null,
  planCard = null,
}: {
  /** L151 — idées suivantes, une ligne chacune. */
  ideas?: FlowHomeItem[]
  /** L151 — « À faire maintenant » (UNE action). */
  todoTitle?: string
  /** L151 — rien de nouveau : phrase et mission la plus utile. */
  nothingNew?: { line: string; mission: string | null } | null
  /** L151 — type passé en tête, à mémoriser (null : assistance). */
  mark?: { type: string; event: string } | null
  /** L151 — ligne « Réglages » (Ce que Flow fait pour moi). */
  settingsHref?: string | null
  /** L151 — plan de la semaine, missions et cartes du plan (gérant). */
  planCard?: ReactNode
  profile: FlowProfile | null
  /** Actions du plan de la semaine qui ne sont pas déjà dans les actions du jour. */
  plan: FlowPlanAction[]
  tenant: string | null
  items?: FlowHomeItem[]
  locked?: string | null
  settings?: ReactNode
  children?: ReactNode
  /** L129 — point du jour (ou carte d'activation), au-dessus de « Cette semaine ». */
  daily?: ReactNode
  /** L129 — ligne de réglage « Point du jour ». */
  dailySettings?: ReactNode
  memoryHref?: string | null
  practicesHref?: string | null
  /** L136 — présentation en 3 écrans (null : déjà vue ou non proposée). */
  intro?: { storageKey: string; note?: string | null } | null
  /** L136 — formule sans Flow : présentation à la place du message de refus. */
  offer?: ReactNode
  /** L136 — false en assistance : le report des lignes hors plan y est refusé. */
  canSnooze?: boolean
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

  // L151 : une fois par jour et par type, le serveur note que ce type est passé en tête.
  const markType = mark?.type
  const markEvent = mark?.event
  useEffect(() => {
    if (markType !== undefined && markEvent !== undefined) void markFlowShownAction(markType, markEvent).catch(() => undefined)
  }, [markType, markEvent])

  const row = "flex min-h-14 w-full items-center justify-between gap-3 border-b border-border py-2 text-left last:border-b-0"

  return (
    <div className="flex flex-col gap-6">
      {!locked && !profile?.answeredAt ? (
        <section className={cn(flowCardClass, "flex flex-col gap-2")}>
          <p className="text-base text-foreground">{getFlowPack().intro}</p>
          <button type="button" onClick={() => setEditStep(0)} className={cn(btnPrimary, "w-full sm:w-auto")}>
            Commencer (4 questions)
          </button>
        </section>
      ) : null}

      {offer}

      {intro ? (
        <FlowIntro
          storageKey={intro.storageKey}
          instagramNote={intro.note}
          onTry={() => (profile?.answeredAt ? undefined : setEditStep(0))}
        />
      ) : null}

      {/* L129 — point du jour (ou carte d'activation) */}
      {daily}

      {items.length > 0 ? (
        <section aria-labelledby="flow-todo" className="flex flex-col">
          {todoTitle ? (
            <h2 id="flow-todo" className="text-base font-semibold text-foreground">
              {todoTitle}
            </h2>
          ) : null}
          <FlowHomeActions items={items} tenant={tenant} onAuthorize={() => setEditStep(3)} canSnooze={canSnooze} />
        </section>
      ) : nothingNew ? (
        <section aria-labelledby="flow-todo" className="flex flex-col gap-1">
          <h2 id="flow-todo" className="text-lg font-semibold text-foreground">
            {nothingNew.line}
          </h2>
          {nothingNew.mission ? <p className="text-base text-muted-foreground">{nothingNew.mission}</p> : null}
        </section>
      ) : null}

      {planCard}

      <FlowIdeas items={ideas} tenant={tenant} onAuthorize={() => setEditStep(3)} />

      {children}

      {settingsHref ? (
        <Link href={settingsHref} className="flex min-h-14 items-center justify-between gap-3 border-y border-border text-base font-semibold text-foreground">
          {getFlowPack().home.page.settings}
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
        </Link>
      ) : null}

      <details className="group border-t border-border">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          {getFlowPack().home.settingsTitle}
          <ChevronRight className="size-5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-6 pb-4">
          {locked ? (
            offer ? null : <p className="text-base text-muted-foreground">{locked}</p>
          ) : (
            <>
              <section aria-label="Plan de la semaine" className="flex flex-col">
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
                {guideHref ? (
                  <Link href={guideHref} className={row}>
                    <span className="text-base text-foreground">{guideLabel}</span>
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
                      className={cn("relative inline-block h-6 w-10 rounded-full transition-colors", helpOn ? "bg-primary" : "bg-muted")}
                    >
                      <span
                        className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", helpOn ? "left-[18px]" : "left-0.5")}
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
            </>
          )}
          {settings}
        </div>
      </details>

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
