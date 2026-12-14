"use client"

import Link from "next/link"

/** L106 (repris de GroomFlow L176) : textes d'erreur en français, sans message technique. */
export const ERREUR_TITRE = "Un souci est survenu"
export const texteErreur = (cible = "l'accueil") =>
  `Quelque chose n'a pas fonctionné de notre côté. Réessayez dans un instant ; si cela continue, revenez à ${cible}.`
export const ERREUR_TEXTE = texteErreur()

type Props = {
  digest?: string
  reset: () => void
  retourHref: string
  retourLabel: string
  /** Destination citée dans le texte (« l'accueil » par défaut). */
  cible?: string
  /** L70 : lien d'appel du detailer (réservation). */
  telephone?: { label: string; href: string }
}

/** Écran d'erreur partagé : jamais le texte brut de l'erreur, seulement sa référence (digest). */
export function ErrorScreen({ digest, reset, retourHref, retourLabel, cible, telephone }: Props) {
  return (
    <div className="flex min-h-[70svh] flex-col px-4 pb-6 pt-10">
      <div className="flex-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{ERREUR_TITRE}</h1>
        <p className="mt-3 max-w-md text-pretty text-base leading-relaxed text-muted-foreground">{texteErreur(cible)}</p>
        {digest ? <p className="mt-6 text-sm text-muted-foreground">Référence à nous communiquer : {digest}</p> : null}
      </div>
      <div className="flex w-full max-w-md flex-col gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-12 items-center justify-center rounded-xl bg-primary px-8 text-base font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Réessayer
        </button>
        {telephone ? (
          <a
            href={telephone.href}
            className="inline-flex h-12 items-center justify-center rounded-xl border border-border px-8 text-base font-medium text-foreground"
          >
            Appeler le {telephone.label}
          </a>
        ) : null}
        <Link
          href={retourHref}
          className="inline-flex h-12 items-center justify-center rounded-xl border border-border px-8 text-base font-medium text-foreground"
        >
          {retourLabel}
        </Link>
      </div>
    </div>
  )
}
