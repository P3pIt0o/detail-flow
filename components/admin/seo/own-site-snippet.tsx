"use client"

import { useState } from "react"

/** Bloc « Vous avez déjà votre site ? » : code de la fiche entreprise (JSON-LD) à copier. */
export function OwnSiteSnippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-6" aria-labelledby="own-site-title">
      <h2 id="own-site-title" className="text-base font-semibold">
        Vous avez déjà votre site ?
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Collez ce code sur votre site pour que Google lise votre fiche entreprise (nom, adresse, horaires, prestations, avis).
      </p>
      <textarea
        readOnly
        value={code}
        rows={5}
        aria-label="Code de la fiche entreprise"
        className="mt-3 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs"
        onFocus={(e) => e.currentTarget.select()}
      />
      <button
        type="button"
        className="mt-2 min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          } catch {
            setCopied(false)
          }
        }}
      >
        {copied ? "Code copié" : "Copier le code"}
      </button>
      <p className="mt-3 text-sm text-muted-foreground">
        Vous avez déjà collé le code de réservation sur votre site ? Recopiez le nouveau code : il évite les sauts d&apos;affichage.
      </p>
    </section>
  )
}
