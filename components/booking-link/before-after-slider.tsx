"use client"

import Image from "next/image"
import { useRef, useState, type PointerEvent } from "react"

/**
 * L157 — Avant/après avec curseur à glisser. Seule la poignée capte le doigt : le
 * reste de la photo laisse défiler les paires. Au clavier : curseur natif.
 */
export function BeforeAfterSlider({ before, after, title }: { before: string; after: string; title: string | null }) {
  const [position, setPosition] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const sizes = "(max-width: 576px) 85vw, 480px"

  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !box.current) return
    const rect = box.current.getBoundingClientRect()
    setPosition(Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)))
  }

  return (
    <div ref={box} className="relative aspect-[4/3] w-full select-none overflow-hidden rounded-2xl bg-muted">
      <Image src={before} alt={title ? `${title} : avant` : "Avant"} fill sizes={sizes} unoptimized loading="lazy" className="object-cover" />
      <Image
        src={after}
        alt={title ? `${title} : après` : "Après"}
        fill
        sizes={sizes}
        unoptimized
        loading="lazy"
        className="object-cover"
        style={{ clipPath: `inset(0 0 0 ${position}%)` }}
      />
      <span className="absolute bottom-2 left-2 rounded-md bg-foreground/80 px-2 py-0.5 text-[11px] font-semibold text-background">Avant</span>
      <span className="absolute bottom-2 right-2 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Après</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(position)}
        onChange={(e) => setPosition(Number(e.target.value))}
        aria-label={title ? `Comparer avant et après : ${title}` : "Comparer avant et après"}
        className="peer sr-only"
      />
      <div
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={drag}
        className="absolute inset-y-0 w-11 -translate-x-1/2 cursor-ew-resize touch-none peer-focus-visible:[&>span]:ring-4 peer-focus-visible:[&>span]:ring-primary"
        style={{ left: `${position}%` }}
        aria-hidden="true"
      >
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-background" />
        <span className="absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background text-xs font-bold text-foreground shadow">
          &lt; &gt;
        </span>
      </div>
    </div>
  )
}
