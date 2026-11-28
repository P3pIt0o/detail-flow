"use client"

import { useState, useTransition } from "react"
import { cancelCampaignAction } from "@/app/admin/(dashboard)/clients/campagnes/actions"

/** L90 — Annule une campagne programmée (crédits SMS rendus côté serveur). */
export function CancelCampaignButton({ campaignId }: { campaignId: number }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="mt-1">
      <button
        type="button"
        disabled={pending}
        className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50"
        onClick={() => {
          if (!window.confirm("Annuler cette campagne ? Aucun message ne sera envoyé.")) return
          setError(null)
          startTransition(async () => {
            const r = await cancelCampaignAction(campaignId)
            if (!r.ok) setError(r.error)
          })
        }}
      >
        {pending ? "Annulation…" : "Annuler la campagne"}
      </button>
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  )
}
