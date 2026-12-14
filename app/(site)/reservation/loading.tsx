"use client"

// Widget : sans cela l'en-tête du site apparaîtrait un instant dans le site hôte (voir `df-embed`, globals.css).
const MASQUER_CHROME_WIDGET = "/[?&]embed=1(&|$)/.test(location.search)&&document.documentElement.classList.add('df-embed')"

/** L70 : squelette instantané de la réservation (aucune requête, aucun nom de marque). */
export default function Loading() {
  return (
    <div
      className="min-h-[70svh] bg-background pb-16 pt-24 md:pt-28 [.df-embed_&]:pt-6"
      aria-busy="true"
      aria-label="Chargement en cours"
      role="status"
    >
      {/* Exécuté au chargement de la page seulement ; inerte en navigation interne (sinon React le signale). */}
      <script
        type={typeof window === "undefined" ? undefined : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: MASQUER_CHROME_WIDGET }}
      />
      <span className="sr-only">Chargement en cours…</span>
      <div className="mx-auto max-w-6xl space-y-3 px-4">
        <div className="h-8 w-3/5 rounded-lg bg-muted md:w-2/5" />
        <div className="h-24 rounded-xl bg-muted" />
        <div className="h-24 rounded-xl bg-muted" />
        <div className="h-24 rounded-xl bg-muted" />
        <div className="h-24 rounded-xl bg-muted" />
      </div>
    </div>
  )
}
