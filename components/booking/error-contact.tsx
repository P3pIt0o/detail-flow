"use client"

import { createContext, type ReactNode } from "react"

export type ErrorContactValue = { phone: string | null; phoneRaw: string | null; homeHref: string }

/** L70 : un écran d'erreur est un composant client, il reçoit les coordonnées du layout serveur par contexte. */
export const ErrorContact = createContext<ErrorContactValue>({ phone: null, phoneRaw: null, homeHref: "/" })

export function ErrorContactProvider({ value, children }: { value: ErrorContactValue; children: ReactNode }) {
  return <ErrorContact.Provider value={value}>{children}</ErrorContact.Provider>
}
