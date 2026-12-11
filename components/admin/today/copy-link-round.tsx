"use client"

import { useState } from "react"
import { Check, Link2 } from "lucide-react"

/** L146 — Bouton rond « Copier mon lien » en tête de l'accueil (même copie que CopyLinkButton). */
export function CopyLinkRound({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      const full = url.startsWith("/") ? `${window.location.origin}${url}` : url
      await navigator.clipboard.writeText(full)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Lien copié" : "Copier mon lien"}
      title="Copier mon lien"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted"
    >
      {copied ? <Check className="size-5" aria-hidden="true" /> : <Link2 className="size-5" aria-hidden="true" />}
    </button>
  )
}
