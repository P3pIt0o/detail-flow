"use client"

import { usePathname } from "next/navigation"
import { ErrorScreen } from "@/components/error-screen"

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Une erreur de l'espace pro ramène à « Aujourd'hui », pas à la vitrine.
  const admin = usePathname()?.startsWith("/admin")
  return admin ? (
    <ErrorScreen digest={error.digest} reset={reset} retourHref="/admin" retourLabel="Retour à Aujourd'hui" cible="Aujourd'hui" />
  ) : (
    <ErrorScreen digest={error.digest} reset={reset} retourHref="/" retourLabel="Retour à l'accueil" />
  )
}
