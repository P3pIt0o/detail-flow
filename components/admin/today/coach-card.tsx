"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { ChevronRight } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { coachAnswerAction, coachFeedbackAction } from "@/app/admin/(dashboard)/coach-actions"
import type { CoachCardView, CoachFeedback } from "@/lib/coach/types"
import { cn } from "@/lib/utils"

const small = "min-h-11 flex-1 px-3 text-sm"

/**
 * L110 — carte « Conseil du jour » (sous « À faire maintenant »). Affichée dès
 * le chargement, sans animation. Première fois : niveau et envoi du matin.
 */
export function CoachCard({ view }: { view: CoachCardView }) {
  const [answered, setAnswered] = useState(view.answered)
  const [askLevel, setAskLevel] = useState(view.askLevel)
  const [askChannel, setAskChannel] = useState(view.askChannel)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const feedback = (value: CoachFeedback) =>
    start(async () => {
      setError(null)
      const r = await coachFeedbackAction({ historyId: view.historyId, feedback: value })
      if (r.ok) setAnswered(true)
      else setError(r.error)
    })

  const answer = (input: { level?: "debutant" | "confirme"; morning?: boolean }) =>
    start(async () => {
      setError(null)
      const r = await coachAnswerAction(input)
      if (!r.ok) return setError(r.error)
      if (input.level) setAskLevel(false)
      if (input.morning !== undefined) setAskChannel(false)
    })

  return (
    <section aria-labelledby="coach-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="coach-title" className="text-sm font-semibold text-primary">
        Conseil du jour · {view.tip.themeLabel}
      </h2>

      {askLevel ? (
        <div className="mt-2">
          <p className="text-lg font-semibold text-foreground">Quel est votre niveau ?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={pending} onClick={() => answer({ level: "debutant" })} className={cn(btnOutline, small)}>
              Je débute
            </button>
            <button type="button" disabled={pending} onClick={() => answer({ level: "confirme" })} className={cn(btnOutline, small)}>
              Je suis confirmé
            </button>
          </div>
        </div>
      ) : answered ? (
        <p className="mt-1 text-lg font-semibold text-foreground">C&apos;est noté. Prochain conseil demain.</p>
      ) : (
        <>
          <p className="mt-1 text-lg font-semibold text-foreground text-balance">{view.tip.title}</p>
          <div className="mt-1 space-y-1 text-base text-foreground">
            {view.tip.lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
          <Link href={view.tip.href} className={cn(btnPrimary, "mt-3 w-full sm:w-auto")}>
            {view.tip.actionLabel}
          </Link>
          {view.canWrite ? (
            <div className="mt-3 flex gap-2 sm:max-w-md">
              <button type="button" disabled={pending} onClick={() => feedback("utile")} className={cn(btnOutline, small)}>
                Utile
              </button>
              <button type="button" disabled={pending} onClick={() => feedback("pas_pour_moi")} className={cn(btnOutline, small)}>
                Pas pour moi
              </button>
              <button type="button" disabled={pending} onClick={() => feedback("plus_tard")} className={cn(btnOutline, small)}>
                Plus tard
              </button>
            </div>
          ) : null}
        </>
      )}

      {askChannel ? (
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-base font-semibold text-foreground">Le recevoir chaque matin ?</p>
          <div className="mt-2 flex gap-2 sm:max-w-md">
            <button type="button" disabled={pending} onClick={() => answer({ morning: true })} className={cn(btnOutline, small)}>
              Oui
            </button>
            <button type="button" disabled={pending} onClick={() => answer({ morning: false })} className={cn(btnOutline, small)}>
              Non merci
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Link href={view.settingsHref} className="mt-3 flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        Régler le coach ›
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
