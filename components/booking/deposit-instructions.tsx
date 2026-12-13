"use client"

import { useState } from "react"
import type { TransferInstructions } from "@/lib/booking/deposit"

/** L185 — coordonnées de virement/Wero d'une réservation, pour SON client uniquement. */
export function DepositInstructions({ amount, transfer }: { amount: string; transfer: TransferInstructions }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(transfer.iban.replace(/\s/g, ""))
      setCopied(true)
    } catch {
      // Presse-papiers refusé : l'IBAN reste affiché, sélectionnable à la main.
    }
  }

  return (
    <div className="w-full rounded-xl border border-primary/40 bg-primary/10 p-4 text-left text-sm text-foreground">
      <p className="font-semibold">
        Acompte de {amount} à régler{transfer.dueLabel ? ` avant le ${transfer.dueLabel}` : ""}
      </p>
      <p className="mt-3">Titulaire : {transfer.holder}</p>
      <p>
        IBAN : <span className="select-all break-words font-semibold">{transfer.iban}</span>
      </p>
      <button
        type="button"
        onClick={copy}
        className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted sm:w-auto"
      >
        {copied ? "IBAN copié" : "Copier l'IBAN"}
      </button>
      {transfer.wero && <p className="mt-3">Ou par Wero : {transfer.wero}</p>}
      <p className="mt-3">
        Référence à indiquer : <span className="select-all font-semibold">{transfer.reference}</span>
      </p>
      <p className="mt-2 text-muted-foreground">Votre rendez-vous sera confirmé dès réception de l&apos;acompte.</p>
    </div>
  )
}
