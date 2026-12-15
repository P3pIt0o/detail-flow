import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { FormationShell, SegmentedBar } from "@/components/formation/shell"
import { DrawnCheck, PathArt } from "@/components/formation/illustrations"
import { PATHS, stepsOfPath } from "@/lib/formation/content"
import { isPathUnlocked, pathProgress } from "@/lib/formation/progress"
import { stepPath } from "@/lib/formation/seo"
import { getFormationUser } from "@/lib/formation/session"
import { listDoneSteps } from "@/lib/formation/store"

export const metadata: Metadata = { title: "Les parcours — Formation DetailFlow", robots: { index: false } }

export default async function Parcours() {
  const user = await getFormationUser()
  if (!user) redirect("/formation/connexion")
  const done = await listDoneSteps(user.id)
  return (
    <FormationShell active="parcours" signedIn done={done}>
      <h1 className="text-[28px] font-extrabold tracking-tight">Tes quatre parcours</h1>
      <p className="fm-muted mt-1 text-[16px]">Chaque parcours s&apos;ouvre à la fin du précédent.</p>
      <div className="fm-cascade mt-6 flex flex-col gap-5">
        {PATHS.map((p) => {
          const steps = stepsOfPath(p.id)
          const open = isPathUnlocked(p.id, done)
          const prog = pathProgress(p.id, done)
          const prev = PATHS[p.number - 2]
          return (
            <section key={p.id} className="fm-card p-5" aria-labelledby={`p-${p.id}`}>
              <div className="flex items-center justify-between gap-3">
                <p className="fm-muted text-sm">Parcours {p.number}</p>
                <PathArt id={p.id} />
              </div>
              <h2 id={`p-${p.id}`} className="text-xl font-bold">{p.title}</h2>
              <p className="fm-muted mt-1 text-[16px]">{p.subtitle}</p>
              {steps.length > 0 ? <div className="mt-4"><SegmentedBar done={prog.done} total={prog.total} label={`Progression du parcours ${p.title}`} /></div> : null}
              {!open && prev ? <p className="mt-3 text-[15px] font-semibold">S&apos;ouvre à la fin de « {prev.title} »</p> : null}
              {steps.length > 0 ? (
                <ol className="mt-3 divide-y fm-line border-t fm-line">
                  {steps.map((s, i) => (
                    <li key={s.key}>
                      {open ? (
                        <Link href={stepPath(s.key)} className="fm-link flex min-h-12 items-center justify-between gap-3 py-2 text-[16px]">
                          <span>{i + 1}. {s.title}</span>
                          <span style={{ color: done.has(s.key) ? "var(--fm-ok)" : undefined }} className="text-sm">{done.has(s.key) ? <>Fait <DrawnCheck /></> : `${s.minutes} min`}</span>
                        </Link>
                      ) : (
                        <p className="fm-muted flex min-h-12 items-center py-2 text-[16px]">{i + 1}. {s.title}</p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <ul className="mt-3 divide-y fm-line border-t fm-line">
                  {(p.upcoming ?? []).map((t) => (
                    <li key={t} className="fm-muted flex min-h-12 items-center justify-between py-2 text-[16px]">
                      <span>{t}</span>
                      <span className="text-sm">Bientôt</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </FormationShell>
  )
}
