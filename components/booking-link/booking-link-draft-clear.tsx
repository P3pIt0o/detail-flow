"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { clearPaidTunnelDraft } from "@/lib/booking-link/tunnel"

/**
 * L108 — paiement non encore confirmé (webhook en retard) : relit la page UNE seule fois après ~5 s
 * (un seul rafraîchissement, pas de boucle) pour afficher « Paiement reçu » si le webhook est arrivé.
 */
export const PAYMENT_RECHECK_DELAY_MS = 5000
export function BookingLinkPaymentRecheck() {
  const router = useRouter()
  useEffect(() => {
    const timer = window.setTimeout(() => router.refresh(), PAYMENT_RECHECK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [router])
  return null
}

/** L108 — monté uniquement quand le serveur confirme le paiement. N'affiche rien. */
export function BookingLinkDraftClear({ slug, reference }: { slug: string; reference: string }) {
  useEffect(() => {
    clearPaidTunnelDraft([() => window.sessionStorage, () => window.localStorage], slug, reference)
  }, [slug, reference])
  return null
}
