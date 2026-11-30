"use client"

import { useEffect, useState, useTransition, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Check } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import {
  FLOW_ALWAYS_ON,
  FLOW_BLOCKERS,
  FLOW_CHANNELS,
  FLOW_PERMISSIONS,
  FLOW_SOON,
  FLOW_STAGES,
  defaultChannels,
  type FlowAnswers,
  type FlowStage,
} from "@/lib/flow/types"
import { saveFlowAnswersAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowBadge } from "./flow-ui"

/**
 * L125 — Questionnaire d'accueil : 4 écrans, une question par écran, valeurs
 * déjà cochées, gros bouton en bas. Plein écran (première connexion ou
 * modification depuis la page Flow).
 */

const TITLES = [
  "Où en êtes-vous ?",
  "Qu'est-ce qui vous freine le plus ?",
  "Comment voulez-vous trouver vos clients ?",
  "Ce que Flow a le droit de faire",
]

function Option({
  on,
  disabled,
  onClick,
  children,
  role = "checkbox",
}: {
  on: boolean
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
  role?: "checkbox" | "radio"
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={on}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={cn(
        "flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-2.5 text-left text-base text-foreground transition-colors",
        on ? "border-primary bg-primary/15" : "border-border hover:bg-muted",
        disabled && "cursor-not-allowed opacity-55 hover:bg-card",
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {on ? <Check className="size-5 shrink-0 text-primary" aria-hidden="true" /> : null}
    </button>
  )
}

const pill = "ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground"

export function FlowQuestionnaire({
  initial,
  startStep = 0,
  mode,
  onClose,
  onDone,
}: {
  initial: FlowAnswers
  startStep?: number
  /** « welcome » : première connexion (« Plus tard ») ; « edit » : depuis la page Flow. */
  mode: "welcome" | "edit"
  onClose: () => void
  onDone: () => void
}) {
  const pack = getFlowPack()
  const [step, setStep] = useState(Math.min(Math.max(startStep, 0), 3))
  const [stage, setStage] = useState<FlowStage>(initial.stage)
  const [blockers, setBlockers] = useState(initial.blockers)
  const [channels, setChannels] = useState(initial.channels)
  const [channelsTouched, setChannelsTouched] = useState(mode === "edit")
  const [permissions, setPermissions] = useState(initial.permissions)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  function pickStage(s: FlowStage) {
    setStage(s)
    // Flow coche les canaux qui conviennent au profil, tant que vous n'y avez pas touché.
    if (!channelsTouched) setChannels(defaultChannels(s))
  }

  function save() {
    setError(null)
    startTransition(async () => {
      const res = await saveFlowAnswersAction({ stage, blockers, channels, permissions })
      if (res.ok) onDone()
      else setError(res.error)
    })
  }

  const last = step === 3
  const primaryLabel = last ? (mode === "welcome" ? "Voir mon plan de la semaine" : "Enregistrer") : "Continuer"
  const secondaryLabel = step === 0 ? (mode === "welcome" ? "Plus tard" : "Annuler") : "Retour"

  // Rendu dans <body> : la carte Flow est animée (`flow-in`, transform), ce qui transformait le
  // « plein écran » (position fixed) en bloc coupé à l'intérieur de la carte (questions invisibles).
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-center bg-background" role="dialog" aria-modal="true" aria-label="Questionnaire Flow">
      <div className="flex h-full w-full max-w-xl flex-col gap-4 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-5 sm:pt-12">
        <div className="flex gap-1.5" aria-label={`Étape ${step + 1} sur 4`}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-muted")} />
          ))}
        </div>
        {step === 0 ? <FlowBadge /> : null}

        <div key={step} className="flow-in flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
          <h2 className="text-2xl font-bold tracking-tight text-foreground text-balance">{TITLES[step]}</h2>
          {step === 1 ? <p className="text-sm text-muted-foreground">Plusieurs choix possibles.</p> : null}
          {step === 2 ? <p className="text-sm text-muted-foreground">J&apos;ai coché ce qui convient à votre situation.</p> : null}

          {step === 0
            ? FLOW_STAGES.map((s) => (
                <Option key={s} role="radio" on={stage === s} onClick={() => pickStage(s)}>
                  {pack.stages[s]}
                </Option>
              ))
            : null}
          {step === 1
            ? FLOW_BLOCKERS.map((b) => (
                <Option key={b} on={blockers.includes(b)} onClick={() => setBlockers(toggle(blockers, b))}>
                  {pack.blockers[b]}
                </Option>
              ))
            : null}
          {step === 2
            ? FLOW_CHANNELS.map((c) => (
                <Option
                  key={c}
                  on={channels.includes(c)}
                  onClick={() => {
                    setChannelsTouched(true)
                    setChannels(toggle(channels, c))
                  }}
                >
                  {pack.channels[c]}
                </Option>
              ))
            : null}
          {step === 3
            ? FLOW_PERMISSIONS.map((p) => {
                const always = FLOW_ALWAYS_ON.includes(p)
                const soon = FLOW_SOON.includes(p)
                return (
                  <Option
                    key={p}
                    on={always || (!soon && permissions[p])}
                    disabled={always || soon}
                    onClick={() => setPermissions({ ...permissions, [p]: !permissions[p] })}
                  >
                    <span className="font-medium">
                      {pack.permissions[p].label}
                      {always ? <span className={pill}>toujours actif</span> : null}
                      {soon ? <span className={pill}>bientôt</span> : null}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">{pack.permissions[p].does}</span>
                  </Option>
                )
              })
            : null}
        </div>

        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={pending}
            onClick={() => (last ? save() : setStep(step + 1))}
            className={cn(btnPrimary, "w-full")}
          >
            {pending ? "Enregistrement…" : primaryLabel}
          </button>
          <button
            type="button"
            onClick={() => (step === 0 ? onClose() : setStep(step - 1))}
            className="min-h-11 text-base font-semibold text-primary"
          >
            {secondaryLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
