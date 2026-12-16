import Link from "next/link"
import type { ReactNode } from "react"
import { BRAND_ASSETS } from "@/lib/brand"
import { PATHS, stepsOfPath } from "@/lib/formation/content"
import { nextStep } from "@/lib/formation/progress"
import { stepPath } from "@/lib/formation/seo"
import { getFormationUser } from "@/lib/formation/session"
import { listDoneSteps } from "@/lib/formation/store"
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
const ICONS: Record<FormationTab, string> = {
  accueil: "M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z",
  parcours: "M5 4v16M5 5h12l-2 4 2 4H5",
  outils: "M14 6a4 4 0 0 0 4 4l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 0-1-1z",
  bibliotheque: "M4 5a2 2 0 0 1 2-2h13v17H6a2 2 0 0 0-2 2zM8 7h7",
}

function TabIcon({ id }: { id: FormationTab }) {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[id]} />
    </svg>
  )
}

/** Sommaire de la barre latérale : Parcours 1 avec une case par étape faite et l'étape en cours, puis les autres parcours. */
function Summary({ done }: { done: ReadonlySet<string> }) {
  const current = nextStep(done)?.key
  const [first, ...others] = PATHS
  return (
    <div className="flex flex-col gap-1" role="group" aria-label="Sommaire">
      <p className="fm-muted px-3.5 pt-2 text-xs font-bold uppercase tracking-wide">Parcours {first.number} · {first.title}</p>
      <ol className="flex flex-col">
        {stepsOfPath(first.id).map((s) => {
          const isDone = done.has(s.key)
          return (
            <li key={s.key}>
              <Link href={stepPath(s.key)} aria-current={s.key === current ? "step" : undefined} className="fm-link fm-step" data-current={s.key === current ? "true" : "false"}>
                <span aria-hidden="true" className="fm-box" data-done={isDone ? "true" : "false"}>{isDone ? "✓" : ""}</span>
                <span>{s.title}</span>
                <span className="sr-only">{isDone ? " (faite)" : s.key === current ? " (en cours)" : ""}</span>
              </Link>
            </li>
          )
        })}
      </ol>
      {others.map((p) =>
        stepsOfPath(p.id).length ? (
          <Link key={p.id} href="/formation/parcours" className="fm-link fm-nav">Parcours {p.number} · {p.title}</Link>
        ) : (
          <p key={p.id} className="fm-muted flex min-h-11 items-center justify-between px-3.5 text-[15px]"><span>{p.title}</span><span className="text-sm">Bientôt</span></p>
        ),
      )}
    </div>
  )
}

export async function FormationShell({ active, signedIn, done, children }: { active: FormationTab | null; signedIn: boolean; done?: ReadonlySet<string>; children: ReactNode }) {
  const entries = signedIn ? searchEntries() : []
  let doneKeys: ReadonlySet<string> = done ?? new Set()
  if (signedIn && !done) {
    const user = await getFormationUser()
    if (user) doneKeys = await listDoneSteps(user.id)
  }
  const lancer = stepsOfPath("lancer")[0]
  return (
    <div className="fm fm-app">
      <aside className="fm-side" aria-label="Formation DetailFlow">
        <Brand />
        {signedIn ? (
          <>
            <nav aria-label="Formation" className="flex flex-col gap-1">
              {TABS.filter((t) => t.id === "accueil").map((t) => (
                <Link key={t.id} href={t.href} aria-current={active === t.id ? "page" : undefined} className="fm-link fm-nav">
                  {t.label}
                </Link>
              ))}
              <Summary done={doneKeys} />
              {TABS.filter((t) => t.id !== "accueil").map((t) => (
                <Link key={t.id} href={t.href} aria-current={active === t.id ? "page" : undefined} className="fm-link fm-nav">
                  {"sideLabel" in t ? t.sideLabel : t.label}
                </Link>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-2">
              <InstallFormationApp />
              <a href="https://detailflow.fr" className="fm-link fm-muted inline-flex min-h-11 items-center px-3.5 text-sm underline">detailflow.fr</a>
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
          {signedIn ? (
            <div className="fm-desk-links mb-4 hidden min-[900px]:flex">
              <div className="w-72"><FormationSearch entries={entries} id="fm-search-desk" /></div>
              <Link href="/formation#dossier" className="fm-link fm-chip">Mon dossier</Link>
              {lancer ? <Link href={stepPath(lancer.key)} className="fm-link fm-chip">Mes 90 premiers jours</Link> : null}
            </div>
          ) : null}
          {signedIn ? <div className="mb-4 min-[900px]:hidden"><InstallFormationApp /></div> : null}
          <div className="fm-page">{children}</div>
        </main>
        {signedIn ? (
          <nav aria-label="Formation" className="fm-bottombar">
            <ul className="fm-tabs">
              {TABS.map((t) => (
                <li key={t.id} className="flex flex-1">
                  <Link href={t.href} aria-current={active === t.id ? "page" : undefined} className="fm-link flex-1">
                    <TabIcon id={t.id} />
                    <span>{t.label}</span>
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
