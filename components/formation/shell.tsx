import Link from "next/link"
import type { ReactNode } from "react"
import "./motion.css"

const TABS = [
  { id: "accueil", href: "/formation", label: "Accueil" },
  { id: "parcours", href: "/formation/parcours", label: "Parcours" },
  { id: "outils", href: "/formation/outils", label: "Outils" },
  { id: "bibliotheque", href: "/formation/bibliotheque", label: "Bibliothèque" },
] as const

export type FormationTab = (typeof TABS)[number]["id"]

/** Cadre commun : contenu centré, barre de navigation en bas sur téléphone (cibles ≥ 48 px), en haut sur ordinateur. */
export function FormationShell({ active, signedIn, children }: { active: FormationTab | null; signedIn: boolean; children: ReactNode }) {
  return (
    <div className="fm min-h-[70vh] pb-28 lg:pb-12">
      <div className="mx-auto max-w-5xl px-4 pt-24 sm:px-6 sm:pt-28 lg:pt-32">
        {signedIn ? (
          <nav aria-label="Formation" className="fm-bottombar lg:mb-6">
            <ul className="mx-auto flex max-w-5xl lg:gap-2">
              {TABS.map((t) => (
                <li key={t.id} className="flex-1 lg:flex-none">
                  <Link
                    href={t.href}
                    aria-current={active === t.id ? "page" : undefined}
                    className="fm-link flex min-h-[56px] items-center justify-center whitespace-nowrap px-1 text-[14px] font-semibold sm:px-3 sm:text-[15px] lg:min-h-12 lg:rounded-full lg:px-5"
                    style={active === t.id ? { color: "var(--fm-blue)", borderTop: "3px solid var(--fm-blue)" } : { color: "var(--fm-muted)", borderTop: "3px solid transparent" }}
                  >
                    {t.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <div className="fm-page">{children}</div>
      </div>
    </div>
  )
}

/** Barre de progression segmentée : une case par étape, remplie à l'ouverture (voir motion.css). */
export function SegmentedBar({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
      <div className="fm-seg">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} data-done={i < done ? "true" : "false"}>
            <i />
          </span>
        ))}
      </div>
    </div>
  )
}
