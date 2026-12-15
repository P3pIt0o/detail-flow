"use client"

import { useEffect, useRef, type ReactNode } from "react"

/** Positions des particules autour du cercle (repère 120 × 120). */
const PARTICLES = [[8, 30], [112, 34], [16, 96], [104, 92], [60, 2], [2, 62], [118, 66]]

/**
 * Célébration sobre : cercle qui se trace, coche, reflet, quelques particules. `<dialog>` natif (focus retenu,
 * Échap ferme). `onClose` est appelé à la fermeture.
 */
export function Celebration({ titre, onClose, children }: { titre: string; onClose: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="fm-fete" aria-labelledby="fete-titre" onClose={onClose}>
      <svg className="mx-auto" width="112" height="112" viewBox="0 0 120 120" aria-hidden="true">
        <circle className="fm-mark fm-draw" pathLength="1" cx="60" cy="60" r="46" />
        <path className="fm-mark fm-draw" pathLength="1" d="M40 62l14 14 28-30" />
        {PARTICLES.map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} className="fm-particle" cx={cx} cy={cy} r="3" />
        ))}
      </svg>
      <h2 id="fete-titre" className="fm-reflet mt-3 text-2xl font-extrabold">{titre}</h2>
      {children}
      <form method="dialog" className="mt-5">
        <button type="submit" className="fm-btn w-full">Continuer</button>
      </form>
    </dialog>
  )
}
