"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import { setProductTrackingAction } from "@/app/admin/(dashboard)/flow/reglages/actions"
import { getConsoPack } from "@/lib/flow/pack"

const { CONSO_TEXTS } = getConsoPack()

/** L142 — ligne « Suivi des produits » de « Ce que Flow fait pour moi » : alertes de consommation et de rupture. */
export function ProductTrackingSetting({ enabled }: { enabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">{CONSO_TEXTS.settingLabel}</h2>
      <p className="text-sm text-muted-foreground">{CONSO_TEXTS.settingSentence}</p>
      {error ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
      <p className="text-sm font-semibold text-foreground">{enabled ? "Activé" : "Désactivé"}</p>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={pending}
        className={btnOutline}
        onClick={() =>
          start(async () => {
            const r = await setProductTrackingAction(!enabled)
            setError(r.ok ? null : (r.error ?? "Enregistrement impossible."))
            router.refresh()
          })
        }
      >
        {enabled ? "Désactiver" : "Activer"}
      </button>
    </section>
  )
}
