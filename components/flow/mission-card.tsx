"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { withTenant } from "@/lib/tenant-link"
import { answerOutreachAction, approveOutreachAction, passProspectAction, type PlanActionResult } from "@/app/admin/(dashboard)/flow/plan-actions"
import { ANSWERS } from "@/lib/flow/agent/missions"
import { getAgentPack } from "@/lib/flow/agent/pack"
import type { MissionView } from "@/lib/flow/agent/results"
import { ChevronRight } from "lucide-react"
import { getFlowPack } from "@/lib/flow/packs"
import { FlowIconTile, FlowSheet, flowCardClass } from "./flow-ui"

/**
 * L151 — une mission en UNE ligne (icône, nom, prochaine étape, pastille « 2 / 6 ») ;
 * un toucher ouvre la feuille avec toutes les étapes et UN bouton.
 */
export function MissionRow({ mission, planId, tenant }: { mission: MissionView; planId: number | null; tenant: string | null }) {
  const [open, setOpen] = useState(false)
  const done = mission.steps.filter((s) => s.state === "done").length
  return (
    <section aria-labelledby="flow-missions-title" className="flex flex-col">
      <h2 id="flow-missions-title" className="text-base font-semibold text-foreground">
        {getFlowPack().home.page.missions}
      </h2>
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-14 w-full items-center gap-3 border-y border-border py-2 text-left">
        <FlowIconTile actionKey="partners_outreach" className="size-9 rounded-lg" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-foreground">{mission.noun}</span>
          <span className="block truncate text-sm text-muted-foreground">{mission.next}</span>
        </span>
        <span className="shrink-0 rounded-full bg-violet-500/15 px-3 py-1 text-sm font-semibold text-violet-500">
          {done} / {mission.steps.length}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <FlowSheet open={open} onClose={() => setOpen(false)} label={mission.noun}>
        <MissionCard mission={mission} planId={planId} tenant={tenant} />
      </FlowSheet>
    </section>
  )
}

/** L147 — mission en 6 étapes : l'étape suivante est toujours affichée, jamais une impasse. */
export function MissionCard({ mission, planId, tenant }: { mission: MissionView; planId: number | null; tenant: string | null }) {
  const router = useRouter()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const labels = getAgentPack().mission.answerLabels

  const run = (fn: () => Promise<PlanActionResult>) =>
    start(async () => {
      const r = await fn()
      const text = r.ok ? r.message : (r.error ?? "Enregistrement impossible.")
      setMessage(text ? { ok: r.ok, text } : null)
      router.refresh()
    })

  return (
    <section aria-labelledby="flow-mission-title" className={flowCardClass}>
      <h2 id="flow-mission-title" className="text-lg font-semibold text-foreground">
        Mission : {mission.noun}
      </h2>
      <ol className="mt-2 flex flex-col gap-1">
        {mission.steps.map((s, i) => (
          <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} className={s.state === "current" ? "text-base font-semibold text-foreground" : "text-sm text-muted-foreground"}>
            {i + 1}. {s.title}
            {s.detail ? ` (${s.detail})` : ""}
            {s.state === "done" ? " — fait" : s.state === "current" ? " — en cours" : ""}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-base text-foreground">
        <span className="font-semibold">Suite : </span>
        {mission.next}
      </p>
      {mission.offNote ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-sm font-semibold text-foreground">{mission.offNote}</p>
          <Link href={withTenant("/admin/flow/reglages#envois", tenant)} className={btnOutline}>
            Réactiver les envois
          </Link>
        </div>
      ) : null}
      {mission.waitingNote ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-sm font-semibold text-foreground">{mission.waitingNote}</p>
          {planId != null ? (
            <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => approveOutreachAction(planId))}>
              Envoyer ces e-mails
            </button>
          ) : null}
        </div>
      ) : null}
      {mission.noEmailNote ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-sm text-foreground">{mission.noEmailNote}</p>
          {mission.noEmailLeads.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
              <span className="text-sm text-foreground">{p.name}</span>
              {p.phone ? (
                <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`} className={btnOutline}>
                  Appeler
                </a>
              ) : null}
              <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => passProspectAction(p.id))}>
                Passer
              </button>
            </div>
          ))}
          <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnOutline}>
            Voir les prospects
          </Link>
        </div>
      ) : null}
      {mission.toAnswer.length ? (
        <ul className="mt-3 flex flex-col gap-2">
          {mission.toAnswer.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 border-t border-border pt-2">
              <p className="text-sm text-foreground">{p.name} vous a-t-il répondu ?</p>
              <div className="flex flex-wrap gap-2">
                {ANSWERS.map((a) => (
                  <button key={a} type="button" disabled={pending} className={btnOutline} onClick={() => run(() => answerOutreachAction(p.id, a))}>
                    {labels[a]}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {mission.proposal ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-foreground">Proposition prête à copier</p>
          <pre className="mt-1 whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-sm text-foreground">{mission.proposal}</pre>
          <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnOutline}>
            Fixer un rendez-vous
          </Link>
        </div>
      ) : null}
      {mission.treated && mission.nextCircle ? (
        <Link href={withTenant("/admin/flow/prospects", tenant)} className={`${btnPrimary} mt-3`}>
          Chercher {mission.nextCircle}
        </Link>
      ) : null}
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "mt-2 text-sm text-foreground" : "mt-2 text-sm font-semibold text-destructive"}>
          {message.text}
        </p>
      ) : null}
    </section>
  )
}
