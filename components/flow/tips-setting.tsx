"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import { setTipsEnabledAction } from "@/app/admin/(dashboard)/flow/tips-actions"

/** L155 — ligne « Astuces du terrain » de « Ce que Flow fait pour moi » (calquée sur « Suivi des produits »). */
export function TipsSetting({ enabled, label, sentence }: { enabled: boolean; label: string; sentence: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">{label}</h2>
      <p className="text-sm text-muted-foreground">{sentence}</p>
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
            const r = await setTipsEnabledAction(!enabled)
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
