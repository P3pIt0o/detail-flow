"use client"

import { useState, useTransition } from "react"
import { setRelancePausedAction } from "@/app/super-admin/clients/actions"
import { Switch } from "@/components/ui/switch"

/** Interrupteur « Relances pour ce client » : réponse immédiate, annulée en cas d'échec. */
export function RelanceSwitch({ companyId, paused }: { companyId: number; paused: boolean }) {
  const [on, setOn] = useState(!paused)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function toggle(value: boolean) {
    setOn(value)
    setError(null)
    startTransition(async () => {
      const res = await setRelancePausedAction(companyId, !value)
      if (!res.ok) {
        setOn(!value)
        setError(res.error ?? "Réglage non enregistré.")
      }
    })
  }

  return (
    <div>
      <label className="flex min-h-11 items-center justify-between gap-3 text-base text-foreground">
        Relances pour ce client
        <Switch checked={on} disabled={pending} onCheckedChange={toggle} />
      </label>
      <p className="text-sm text-muted-foreground" role={error ? "alert" : "status"}>
        {error ?? (on ? "Activées." : "En pause : aucun message ne partira.")}
      </p>
    </div>
  )
}
