"use client"

import { useEffect, useState } from "react"
import { nextNetworkState, type NetworkState } from "@/lib/admin/network-status"

export function NetworkBannerView({ state }: { state: NetworkState }) {
  if (state === "online") return null
  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-40 flex min-h-11 items-center justify-center bg-amber-400 px-4 py-2 text-center text-sm font-medium text-amber-950"
    >
      Pas de réseau. Vos changements ne sont pas enregistrés.
    </div>
  )
}

/** L106 : bandeau « Pas de réseau » de l'espace pro (événements du navigateur seulement). */
export function NetworkBanner() {
  const [state, setState] = useState<NetworkState>("online")

  useEffect(() => {
    const on = () => setState(nextNetworkState("online"))
    const off = () => setState(nextNetworkState("offline"))
    if (!navigator.onLine) off()
    window.addEventListener("online", on)
    window.addEventListener("offline", off)
    return () => {
      window.removeEventListener("online", on)
      window.removeEventListener("offline", off)
    }
  }, [])

  return <NetworkBannerView state={state} />
}
