"use client"

import { useState, useTransition } from "react"
import { toggleCheckAction } from "@/app/marketing/formation/actions"

/** Cases à cocher : retour immédiat (optimiste), enregistrement sur le compte en arrière-plan, retour en arrière en cas d'échec. */
export function Checks({
  stepKey,
  items,
  initial,
  signedIn,
}: {
  stepKey: string
  items: Array<{ key: string; label: string }>
  initial: string[]
  signedIn: boolean
}) {
  const [on, setOn] = useState<Set<string>>(new Set(initial))
  const [, start] = useTransition()
  const toggle = (itemKey: string, checked: boolean) => {
    setOn((prev) => {
      const next = new Set(prev)
      if (checked) next.add(itemKey)
      else next.delete(itemKey)
      return next
    })
    if (!signedIn) return
    start(async () => {
      const res = await toggleCheckAction(stepKey, itemKey, checked)
      if (!res.ok) {
        setOn((prev) => {
          const next = new Set(prev)
          if (checked) next.delete(itemKey)
          else next.add(itemKey)
          return next
        })
      }
    })
  }
  const list = (
    <ul className="divide-y fm-line">
      {items.map((it) => (
        <li key={it.key}>
          <label className="flex min-h-[56px] cursor-pointer items-center gap-3 py-2 text-[16px]">
            <input type="checkbox" className="sr-only" checked={on.has(it.key)} onChange={(e) => toggle(it.key, e.target.checked)} />
            <span className="fm-tick" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <span>{it.label}</span>
          </label>
        </li>
      ))}
    </ul>
  )
  // Checklists « Tes outils » : phrase sous l'outil, les cases sont enregistrées sur le compte.
  if (!signedIn || !stepKey.startsWith("outil:")) return list
  return (
    <>
      {list}
      <p className="fm-muted py-3 text-sm print:hidden">Tes réponses sont gardées sur ton compte.</p>
    </>
  )
}
