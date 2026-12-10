"use client"

import { Children, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * L157 — Filtres « Tout » + catégories. Les sections (une par catégorie, dans
 * l'ordre de `titles`) sont rendues par le serveur puis simplement masquées.
 */
export function BookingLinkFilters({ titles, heading, children }: { titles: string[]; heading?: ReactNode; children: ReactNode }) {
  const [selected, setSelected] = useState<number | null>(null)
  const chip = (active: boolean) =>
    cn(
      "min-h-9 rounded-full border px-3.5 text-sm font-semibold transition-colors",
      active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
    )
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Catégories">
        <button type="button" className={chip(selected === null)} aria-pressed={selected === null} onClick={() => setSelected(null)}>
          Tout
        </button>
        {titles.map((title, i) => (
          <button key={title} type="button" className={chip(selected === i)} aria-pressed={selected === i} onClick={() => setSelected(i)}>
            {title}
          </button>
        ))}
      </div>
      {heading}
      {Children.map(children, (child, i) => (
        <div hidden={selected !== null && selected !== i}>{child}</div>
      ))}
    </>
  )
}
