"use client"

import { useState, useTransition } from "react"
import { answerFlowInviteAction } from "@/app/admin/(dashboard)/flow/actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { getFlowPack } from "@/lib/flow/pack"

/** Encart de l'écran Aujourd'hui : disparaît dès qu'on répond. */
export function FlowInviteCard({ callTime }: { callTime: string }) {
  const t = getFlowPack().calls.invite
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (hidden) return null

  const answer = (accept: boolean) =>
    start(async () => {
      const res = await answerFlowInviteAction(accept)
      if (res.ok) setHidden(true)
      else setError(res.error ?? null)
    })

  return (
    <section aria-labelledby="flow-invite-title" className="rounded-2xl border border-primary/40 bg-primary/5 p-4 sm:p-5">
      <h2 id="flow-invite-title" className="text-lg font-semibold text-foreground text-balance">
        {t.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.body(callTime)}</p>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" disabled={pending} onClick={() => answer(true)} className={btnPrimary}>
          {t.yes}
        </button>
        <button type="button" disabled={pending} onClick={() => answer(false)} className={btnOutline}>
          {t.no}
        </button>
      </div>
    </section>
  )
}
