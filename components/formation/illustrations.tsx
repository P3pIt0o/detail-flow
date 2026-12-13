/** L179 — Une illustration maison par parcours, au trait, aux couleurs de la formation. Décorative. */
const ART: Record<string, string> = {
  // Voiture
  demarrer: "M8 46V36l12-4 10-12h26l12 12 18 4v10H8M23 46a7 7 0 1 0 14 0a7 7 0 1 0-14 0M61 46a7 7 0 1 0 14 0a7 7 0 1 0-14 0",
  // Repère sur la carte et trajet
  lancer: "M62 8c-9 0-15 7-15 15c0 11 15 23 15 23s15-12 15-23c0-8-6-15-15-15M57 23a5 5 0 1 0 10 0a5 5 0 1 0-10 0M10 54c8-14 20 4 30-8",
  // Courbe qui monte
  developper: "M12 8v46h74M22 44l16-14l12 8l26-24M62 14h14v14",
  // Atelier
  structurer: "M10 54V24l38-16l38 16v30M28 54V32h40v22M28 42h40M6 54h84",
}

export function PathArt({ id }: { id: string }) {
  return (
    <svg className="fm-art" width="72" height="48" viewBox="0 0 96 64" aria-hidden="true">
      <path d={ART[id] ?? ART.demarrer} />
    </svg>
  )
}

/** Coche qui se dessine (ligne cochée du dossier). */
export function DrawnCheck() {
  return (
    <svg className="inline-block align-[-2px]" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="fm-draw" pathLength="1" d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}
