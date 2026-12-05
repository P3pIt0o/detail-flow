"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { BACK_ONLINE_MS, nextNetworkState, type NetworkState } from "@/lib/admin/network-status"

export function NetworkBannerView({ state }: { state: NetworkState }) {
  if (state === "online") return null
  const offline = state === "offline"
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "sticky top-0 z-40 flex min-h-11 items-center justify-center px-4 py-2 text-center text-sm font-medium",
        offline ? "bg-amber-400 text-amber-950" : "bg-emerald-600 text-white",
      )}
    >
      {offline ? "Pas de réseau. Vos changements ne sont pas enregistrés : réessayez dès que la connexion revient." : "De retour en ligne"}
    </div>
  )
}

/** L106 : bandeau « Pas de réseau » de l'espace pro (événements du navigateur seulement). */
export function NetworkBanner() {
  const [state, setState] = useState<NetworkState>("online")

  useEffect(() => {
    const apply = (e: "online" | "offline" | "timeout") => setState((s) => nextNetworkState(s, e))
    if (!navigator.onLine) apply("offline")
    const on = () => apply("online")
    const off = () => apply("offline")
    window.addEventListener("online", on)
    window.addEventListener("offline", off)
    return () => {
      window.removeEventListener("online", on)
      window.removeEventListener("offline", off)
    }
  }, [])

  useEffect(() => {
    if (state !== "back") return
    const t = setTimeout(() => setState((s) => nextNetworkState(s, "timeout")), BACK_ONLINE_MS)
    return () => clearTimeout(t)
  }, [state])

  return <NetworkBannerView state={state} />
}
