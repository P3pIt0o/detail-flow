"use client"

import { useState, useTransition } from "react"
import { Check, X, CheckCheck, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { updateBookingStatus, type ActionResult } from "@/app/admin/(dashboard)/actions"
import type { BookingStatus } from "@/lib/booking/status"

type Transition = { to: BookingStatus; label: string; icon: typeof Check; variant?: "default" | "outline" | "destructive" }

// Boutons d'action proposés selon le statut courant.
const TRANSITIONS: Record<BookingStatus, Transition[]> = {
  pending_deposit: [
    { to: "confirmed", label: "Confirmer", icon: Check },
    { to: "cancelled", label: "Annuler", icon: X, variant: "destructive" },
  ],
  confirmed: [
    { to: "completed", label: "Marquer terminée", icon: CheckCheck },
    { to: "cancelled", label: "Annuler", icon: X, variant: "destructive" },
  ],
  completed: [],
  cancelled: [{ to: "pending_deposit", label: "Réactiver", icon: RotateCcw, variant: "outline" }],
}

export function BookingStatusActions({
  bookingId,
  status,
  customerEmail,
  onDone,
}: {
  bookingId: number
  status: string
  /** `undefined` : inconnu ici ; chaîne vide : aucun e-mail. */
  customerEmail?: string | null
  onDone?: () => void
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const transitions = TRANSITIONS[status as BookingStatus] ?? []

  if (transitions.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucune action disponible.</p>
  }

  function run(to: BookingStatus) {
    setError(null)
    // Annuler est lourd de conséquences : boîte de confirmation avant l'action (comportement serveur inchangé).
    if (to === "cancelled" && !confirmCancel) {
      setConfirmCancel(true)
      return
    }
    setConfirmCancel(false)
    startTransition(async () => {
      const res: ActionResult = await updateBookingStatus(bookingId, to)
      if (!res.ok) setError(res.error ?? "Erreur inconnue.")
      else onDone?.()
    })
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {transitions.map((t) => {
          const Icon = t.icon
          return (
            <Button
              key={t.to}
              size="sm"
              variant={t.variant ?? "default"}
              disabled={pending}
              onClick={() => run(t.to)}
            >
              <Icon className="mr-1.5 h-4 w-4" />
              {t.label}
            </Button>
          )
        })}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {confirmCancel && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={() => setConfirmCancel(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="cancel-title" className="w-full max-w-sm space-y-3 rounded-xl border border-border bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <h2 id="cancel-title" className="text-base font-semibold text-foreground">Annuler ce rendez-vous ?</h2>
            <p className="text-sm text-muted-foreground">
              {customerEmail === undefined
                ? "Si son adresse e-mail est connue, le client reçoit un e-mail d'annulation."
                : customerEmail
                  ? "Un e-mail d'annulation sera envoyé au client."
                  : "Aucun e-mail connu : prévenez le client."}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="min-h-11" onClick={() => setConfirmCancel(false)}>Garder</Button>
              <Button variant="destructive" className="min-h-11" disabled={pending} onClick={() => run("cancelled")}>Annuler le RDV</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
