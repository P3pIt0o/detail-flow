"use client"

import { useEffect, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

const two = (n: number) => String(n).padStart(2, "0")

/** Durée restante → « 61 j 04 h 12 min 09 s ». */
export function formatCountdown(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 86_400)} j ${two(Math.floor(s / 3600) % 24)} h ${two(Math.floor(s / 60) % 60)} min ${two(s % 60)} s`
}

/**
 * Compte à rebours du prix de lancement. Le premier rendu utilise l'heure du serveur (`nowMs`, aucun saut à
 * l'hydratation), puis celle du navigateur. Échéance passée : tout disparaît, `children` compris (mentions liées).
 * Affichage seulement : le Checkout recalcule le prix côté serveur.
 */
export function OfferCountdown({
  endsAtMs,
  nowMs,
  label,
  className,
  children,
}: {
  endsAtMs: number
  nowMs: number
  label?: string
  className?: string
  children?: ReactNode
}) {
  const [now, setNow] = useState(nowMs)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
  const left = endsAtMs - now
  if (left <= 0) return null
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {label ? <p className="text-xs text-muted-foreground">{label}</p> : null}
      {/* role="timer" : pas d'annonce vocale à chaque seconde. */}
      <p role="timer" className="font-mono text-lg font-semibold tabular-nums text-foreground">
        {formatCountdown(left)}
      </p>
      {children}
    </div>
  )
}
