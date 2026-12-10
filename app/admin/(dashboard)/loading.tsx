/** L106 : squelette instantané de l'espace pro (aucune requête), annoncé en français. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl space-y-3" aria-busy="true" aria-label="Chargement en cours" role="status">
      <span className="sr-only">Chargement en cours…</span>
      <div className="h-8 w-40 rounded-lg bg-muted" />
      <div className="h-24 rounded-xl bg-muted" />
      <div className="h-24 rounded-xl bg-muted" />
      <div className="h-24 rounded-xl bg-muted" />
    </div>
  )
}
