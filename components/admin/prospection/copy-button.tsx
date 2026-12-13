"use client"

import { useState } from "react"
import { Copy } from "lucide-react"
import { btnOutline } from "@/components/admin/booking-hub/styles"

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className={btnOutline}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 2000)
        } catch {
          setDone(false)
        }
      }}
    >
      <Copy className="size-4" aria-hidden="true" />
      {done ? "Copié" : "Copier"}
    </button>
  )
}

/** Ouvre la fenêtre d'impression du navigateur (« Enregistrer en PDF »). */
export function PrintButton({ label = "Télécharger en PDF" }: { label?: string }) {
  return (
    <button type="button" className={`${btnOutline} print:hidden`} onClick={() => window.print()}>
      {label}
    </button>
  )
}
