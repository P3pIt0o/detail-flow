"use client"

import type { ReactNode } from "react"
import { useSearchParams } from "next/navigation"

/**
 * Retire son contenu tant que l'onglet `tab` des Paramètres est affiché. L'onglet
 * courant est lu dans l'adresse (comme `SettingsTabs`), sinon `defaultTab`.
 */
export function HideOnTab({
  tab,
  defaultTab,
  children,
}: {
  tab: string
  defaultTab: string | undefined
  children: ReactNode
}) {
  const current = useSearchParams().get("tab") ?? defaultTab
  return current === tab ? null : <>{children}</>
}
