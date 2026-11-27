import Link from "next/link"

/** Formule sans blog (Essentiel, gratuit) : entrée visible, lien vers les formules, aucun éditeur (décision L56). */
export function BlogLocked() {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
      <span className="mb-3 inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">Indépendant et plus</span>
      <h1 className="text-lg font-semibold">Blog</h1>
      <p className="mt-2 text-sm text-muted-foreground">Publiez des articles sur votre site pour vous faire trouver près de chez vous.</p>
      <Link
        href="/admin/abonnement"
        className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
      >
        Voir les formules
      </Link>
    </div>
  )
}

/** Site sur mesure sans blog (Cleanyzer, Rozan). */
export function BlogUnavailable() {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
      <h1 className="text-lg font-semibold">Le blog n&apos;est pas disponible sur votre site</h1>
    </div>
  )
}
