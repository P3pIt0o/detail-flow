"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Check, Copy, MessageCircle, MessageSquare, X } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"

/** L125 — Briques d'interface de Flow (pastille, feuille, message à copier). */

export const FLOW_NAME = "Flow"

export function FlowOrb({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("flow-orb inline-block size-[22px] shrink-0 rounded-full", className)} />
}

export function FlowBadge({ children = FLOW_NAME }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 font-bold text-foreground">
      <FlowOrb />
      {children}
    </span>
  )
}

export const flowCardClass =
  "flow-in rounded-2xl border border-primary/50 bg-gradient-to-br from-primary/20 to-card p-4 sm:p-5"

/** Feuille qui monte du bas (mobile) / carte centrée (ordinateur). Échap ou fond : fermer. */
export function FlowSheet({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={label}>
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="flow-up relative max-h-[90svh] w-full overflow-y-auto rounded-t-3xl border-t border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-3xl sm:border">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute right-3 top-3 inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>
  )
}

/** Message prêt à envoyer À LA MAIN : copier, ou ouvrir WhatsApp / SMS (le pro choisit le contact). */
export function MessageBox({ message }: { message: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="whitespace-pre-line rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground">{message}</p>
      <button type="button" onClick={copy} className={btnPrimary} aria-live="polite">
        {copied ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
        {copied ? "Copié" : "Copier le message"}
      </button>
      <div className="grid grid-cols-2 gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={btnOutline}
        >
          <MessageCircle className="size-5" aria-hidden="true" />
          WhatsApp
        </a>
        <a href={`sms:?&body=${encodeURIComponent(message)}`} className={btnOutline}>
          <MessageSquare className="size-5" aria-hidden="true" />
          SMS
        </a>
      </div>
      <p className="text-xs text-muted-foreground">Rien n&apos;est envoyé sans vous.</p>
    </div>
  )
}
