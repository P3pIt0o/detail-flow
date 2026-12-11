import Link from "next/link"
import { Lock, Loader2 } from "lucide-react"
import { FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"

/** Formule sans le droit `ad_campaigns` : jamais une 404, on oriente vers l'abonnement. */
export function CampaignsLocked({ href }: { href: string }) {
  return (
    <div className="flex max-w-lg flex-col items-start gap-3 rounded-xl border border-border bg-card p-5">
      <p className="flex items-center gap-2 font-semibold text-foreground">
        <Lock className="size-4" aria-hidden="true" />
        {FEATURE_LOCKED_MESSAGE}
      </p>
      <Link
        href={href}
        className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Voir mon abonnement
      </Link>
    </div>
  )
}

/** Droit présent mais migration non appliquée : état d'attente, aucun faux « 0 ». */
export function CampaignsInitializing() {
  return (
    <div className="flex max-w-lg flex-col items-center rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
      <Loader2 className="mb-3 size-6 animate-spin text-muted-foreground" aria-hidden="true" />
      <p className="font-semibold text-foreground">Le module Campagnes pub est en cours d&apos;installation</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Il sera disponible dans un instant. Vos réservations continuent d&apos;être enregistrées normalement.
      </p>
    </div>
  )
}
