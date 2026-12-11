"use client"

import { useEffect, useState } from "react"
import { EmbedFrameSync } from "@/components/booking/embed-frame-sync"

/**
 * L108 — Dans une iframe (widget), toutes les pages du tunnel (liste, étapes,
 * paiement, retour) publient leur hauteur au site hôte. Hors iframe : rien.
 */
export function BookingLinkFrameSync() {
  const [framed, setFramed] = useState(false)
  useEffect(() => {
    try {
      setFramed(window.self !== window.top)
    } catch {
      setFramed(true)
    }
  }, [])
  return framed ? <EmbedFrameSync /> : null
}
