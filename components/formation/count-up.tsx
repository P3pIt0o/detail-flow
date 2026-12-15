"use client"

import { useEffect, useRef, useState } from "react"
import { formatEuroCents } from "@/lib/formation/calculators"

/** Montant qui défile jusqu'au résultat (400 ms). Le lecteur d'écran n'entend que le résultat. */
export function CountUp({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents)
  const current = useRef(cents)
  useEffect(() => {
    const from = current.current
    const show = (v: number) => {
      current.current = v
      setShown(v)
    }
    if (from === cents || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return show(cents)
    const t0 = performance.now()
    let frame = requestAnimationFrame(function tick(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 400))
      show(Math.round(from + (cents - from) * p))
      if (p < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [cents])
  return (
    <>
      <span aria-hidden="true">{formatEuroCents(shown)}</span>
      <span className="sr-only">{formatEuroCents(cents)}</span>
    </>
  )
}
