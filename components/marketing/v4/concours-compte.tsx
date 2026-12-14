"use client"

import { useEffect, useState } from "react"
import { CONCOURS_FIN } from "@/lib/marketing/concours-noel"

function reste(now: number) {
  const s = Math.max(0, Math.floor((CONCOURS_FIN - now) / 1000))
  return [
    [Math.floor(s / 86400), "jours"],
    [Math.floor((s % 86400) / 3600), "heures"],
    [Math.floor((s % 3600) / 60), "minutes"],
    [s % 60, "secondes"],
  ] as const
}

/** Compte à rebours jusqu'à la fin des participations (24 décembre, 18 h). */
export function ConcoursCompte({ initialNow }: { initialNow: number }) {
  const [now, setNow] = useState(initialNow)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now > CONCOURS_FIN)
    return <p className="text-lg font-semibold">Les participations sont closes. Gagnant révélé le 24 décembre à 19 h.</p>
  const r = reste(now)
  return (
    <div className="flex gap-2 sm:gap-3" role="timer" aria-label={`Fin du concours dans ${r[0][0]} jours et ${r[1][0]} heures`}>
      {r.map(([v, l]) => (
        <div key={l} className="flex min-w-[72px] flex-col items-center overflow-hidden rounded-2xl border border-border bg-card/70 px-3 py-3 backdrop-blur-sm sm:min-w-[84px]">
          <span key={v} className="tic text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl">{String(v).padStart(2, "0")}</span>
          <span className="mt-0.5 text-sm font-medium text-muted-foreground">{l}</span>
        </div>
      ))}
    </div>
  )
}
