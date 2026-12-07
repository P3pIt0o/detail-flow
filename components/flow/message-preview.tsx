"use client"

import { useState } from "react"

/** L136 — « Voir le message » : le texte exact, replié au chargement. */
export function MessagePreview({ label, message }: { label: string; message: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col items-start">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-11 text-sm font-semibold text-primary">
        {label}
      </button>
      {open ? (
        <p className="w-full rounded-xl border border-border bg-card p-3 text-sm break-words whitespace-pre-wrap text-foreground">{message}</p>
      ) : null}
    </div>
  )
}
