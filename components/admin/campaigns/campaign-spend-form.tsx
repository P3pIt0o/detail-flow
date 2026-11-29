"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveSpendAction } from "@/app/admin/(dashboard)/campagnes/actions"

/** Saisie du budget dépensé de la semaine en cours (un seul champ). */
export function CampaignSpendForm({ campaignId, initial }: { campaignId: number; initial: string }) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        startTransition(async () => {
          const res = await saveSpendAction(campaignId, value)
          if (res.ok) router.refresh()
          else setError(res.error)
        })
      }}
    >
      <label className="text-sm text-muted-foreground" htmlFor="spend">
        Budget dépensé cette semaine (€)
      </label>
      <div className="flex gap-2">
        <input
          id="spend"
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
