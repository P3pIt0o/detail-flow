"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { markDepositReceived } from "@/app/admin/(dashboard)/actions"

export function DepositReceivedButton({ bookingId }: { bookingId: number }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function received() {
    setError(null)
    startTransition(async () => {
      const r = await markDepositReceived(bookingId)
      if (!r.ok) setError(r.error ?? "Erreur")
      else router.refresh()
    })
  }

  return (
    <div className="w-full sm:w-auto">
      <Button onClick={received} disabled={pending} className="min-h-11 w-full sm:w-auto">
        {pending ? "Enregistrement…" : "J'ai reçu l'acompte"}
      </Button>
      {error && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
