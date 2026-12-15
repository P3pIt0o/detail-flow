import Link from "next/link"
import type { ReactNode } from "react"
import { BRAND_ASSETS } from "@/lib/brand"
import { TABS, searchEntries } from "@/lib/formation/shell-data"
import { InstallFormationApp } from "./install-app"
import { FormationSearch } from "./search"
import "./motion.css"

export type FormationTab = (typeof TABS)[number]["id"]

function Brand() {
  return (
    <Link href="/formation" className="fm-link flex min-h-12 items-center gap-2 font-extrabold">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BRAND_ASSETS.icon192} alt="" width={28} height={28} className="size-7 rounded-lg" />
      <span>Formation<span className="max-[419px]:hidden"> DetailFlow</span></span>
    </Link>
  )
}

/**
 * Cadre « appli » de /formation (L189) : barre latérale dès 900 px ; sur téléphone, en-tête d'une ligne
 * et barre du bas d'une ligne (cibles ≥ 56 px). Sans l'en-tête ni le pied de la vitrine.
 */
export function FormationShell({ active, signedIn, children }: { active: FormationTab | null; signedIn: boolean; children: ReactNode }) {
  const entries = signedIn ? searchEntries() : []
  return (
    <div className="fm fm-app">
      <aside className="fm-side" aria-label="Formation DetailFlow">
        <Brand />
        {signedIn ? (
          <>
            <FormationSearch entries={entries} id="fm-search-side" />
            <nav aria-label="Formation" className="flex flex-col gap-1">
              {TABS.map((t) => (
                <Link key={t.id} href={t.href} aria-current={active === t.id ? "page" : undefined} className="fm-link fm-nav">
                  {t.label}
                </Link>
              ))}
            </nav>
            <div className="mt-auto">
              <InstallFormationApp />
            </div>
          </>
        ) : (
          <Link href="/formation/connexion" className="fm-btn">Commencer gratuitement</Link>
        )}
      </aside>

      <div className="min-w-0">
        <header className="fm-top">
          <Brand />
          {signedIn ? <div className="ml-auto w-36 min-[420px]:w-48 sm:w-64"><FormationSearch entries={entries} id="fm-search-top" /></div> : <Link href="/formation/connexion" className="fm-link ml-auto inline-flex min-h-12 items-center font-semibold" style={{ color: "var(--fm-blue)" }}>Se connecter</Link>}
        </header>
        <main className="fm-main">
          {signedIn ? <div className="mb-4 min-[900px]:hidden"><InstallFormationApp /></div> : null}
          <div className="fm-page">{children}</div>
        </main>
        {signedIn ? (
          <nav aria-label="Formation" className="fm-bottombar">
            <ul className="fm-tabs">
              {TABS.map((t) => (
                <li key={t.id} className="flex flex-1">
                  <Link href={t.href} aria-current={active === t.id ? "page" : undefined} className="fm-link flex-1">
                    {t.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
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
