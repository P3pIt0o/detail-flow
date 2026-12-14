"use client"

import { useContext } from "react"
import { ErrorContact } from "@/components/booking/error-contact"
import { ErrorScreen } from "@/components/error-screen"

/** L70 : côté client final, ni message technique ni référence ; le téléphone du detailer s'il existe. */
export default function ReservationError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { phone, phoneRaw, homeHref } = useContext(ErrorContact)
  return (
    <ErrorScreen
      reset={reset}
      retourHref={homeHref}
      retourLabel="Retour à l'accueil"
      telephone={phone ? { label: phone, href: `tel:${phoneRaw ?? phone}` } : undefined}
    />
  )
}
