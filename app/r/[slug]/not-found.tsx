import { BOOKING_POWERED_BY } from "@/lib/brand"

/** L108 — Lien introuvable : aucun lien de sortie (tunnel fermé). */
export default function BookingLinkNotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-6 text-center">
      <h1 className="text-xl font-semibold text-foreground">Lien de réservation introuvable</h1>
      <p className="mt-2 text-sm text-muted-foreground">Vérifiez l&apos;adresse transmise par le professionnel.</p>
      <p className="mt-10 text-xs text-muted-foreground">{BOOKING_POWERED_BY}</p>
    </div>
  )
}
