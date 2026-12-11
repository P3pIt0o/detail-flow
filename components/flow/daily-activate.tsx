"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { activateDailyAction } from "@/app/admin/(dashboard)/flow/point-actions"
import { FlowBadge, flowCardClass } from "./flow-ui"

const LATER_KEY = "flow_daily_later_v1"

/**
 * L129 — « Un point chaque matin ? » (D1) : rien ne part avant « Activer ».
 * Heure pré-remplie (8 h), SMS coché et décochable, coût annoncé.
 */
export function DailyActivate({
  intro,
  defaultTime,
  smsPossible,
  hideLater = false,
}: {
  intro: string
  defaultTime: string
  /** Droit SMS et solde > 0 : sinon message dans l'espace pro seulement. */
  smsPossible: boolean
  hideLater?: boolean
}) {
  const router = useRouter()
  const [time, setTime] = useState(defaultTime)
  const [sms, setSms] = useState(smsPossible)
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState(false)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (hideLater) return
    try {
      if (sessionStorage.getItem(LATER_KEY) === "1") setHidden(true)
    } catch {
      /* stockage indisponible */
    }
  }, [hideLater])

  if (hidden) return null

  function activate() {
    setError(null)
    start(async () => {
      const res = await activateDailyAction({ time, sms: smsPossible && sms })
      if (!res.ok) setError(res.error)
      else router.refresh()
    })
  }

  function later() {
    try {
      sessionStorage.setItem(LATER_KEY, "1")
    } catch {
      /* stockage indisponible */
    }
    setHidden(true)
  }

  const line = "flex min-h-[52px] items-center justify-between gap-3 border-b border-border py-2"

  return (
    <section aria-label="Point du jour" className={cn(flowCardClass, "flex flex-col gap-2")}>
      <FlowBadge />
      <p className="text-xl font-bold text-foreground">Un point chaque matin ?</p>
      <p className="text-base text-foreground">{intro}</p>
      <label className={line}>
        <span className="text-base text-foreground">Heure</span>
        <input
          type="time"
          value={time}
          step={900}
          onChange={(e) => setTime(e.target.value)}
          className="min-h-11 rounded-lg border border-border bg-background px-2 font-semibold text-primary"
        />
      </label>
      {smsPossible ? (
        <label className={line}>
          <span className="flex flex-col">
            <span className="text-base text-foreground">Me prévenir par SMS</span>
            <span className="text-sm text-muted-foreground">1 SMS par matin = 1 crédit SMS</span>
          </span>
          <input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} className="size-6 accent-primary" />
        </label>
      ) : (
        <p className="text-sm text-muted-foreground">Sans crédit SMS, le point du jour s&apos;affiche seulement ici.</p>
      )}
      <button type="button" onClick={activate} disabled={pending} className={cn(btnPrimary, "w-full")}>
        Activer le point du jour
      </button>
      {hideLater ? null : (
        <button type="button" onClick={later} className="min-h-11 text-sm text-muted-foreground">
          Plus tard
        </button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}
