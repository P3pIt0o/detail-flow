"use client"

import { useId, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveSpendAction } from "@/app/admin/(dashboard)/campagnes/actions"

/**
 * Saisie du budget dépensé d'une semaine (un seul champ).
 * Sans `week` : semaine en cours ; avec `week` : saisie ou correction d'une semaine terminée.
 */
export function CampaignSpendForm({
  campaignId,
  initial,
  week,
  label = "Budget dépensé cette semaine (€)",
}: {
  campaignId: number
  initial: string
  week?: number
  label?: string
}) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  // Le champ principal et la correction de l'historique peuvent viser la même semaine.
  const inputId = useId()
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        startTransition(async () => {
          const res = await saveSpendAction(campaignId, value, week)
          if (res.ok) router.refresh()
          else setError(res.error)
        })
      }}
    >
      <label className="text-sm text-muted-foreground" htmlFor={inputId}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-40 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
        />
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          Enregistrer
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  )
}
