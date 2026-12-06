"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Check } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import { withTenant } from "@/lib/tenant-link"
import {
  answerAutoOfferAction,
  approveOutreachAction,
  markOutcomeAction,
  markRepliedAction,
  skipPlanAction,
  validatePlanAction,
  type PlanActionResult,
} from "@/app/admin/(dashboard)/flow/plan-actions"
import type { AgentView } from "@/lib/flow/agent/view"
import { flowCardClass } from "./flow-ui"
import { MissionRow } from "./mission-card"

const RESULTS = [
  ["reply", "Il a répondu"],
  ["meeting", "Rendez-vous pris"],
  ["client", "Client gagné"],
] as const
const RESULT_LABEL: Record<string, string> = Object.fromEntries(RESULTS)

/** L137 — « Voici mon plan pour cette semaine » : valider d'un geste, retirer, ou passer. */
export function WeekPlanCard({ view, tenant }: { view: AgentView; tenant: string | null }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [removed, setRemoved] = useState<string[]>([])
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const plan = view.plan

  const run = (fn: () => Promise<PlanActionResult>) =>
    start(async () => {
      const r = await fn()
      const text = r.ok ? r.message : (r.error ?? "Enregistrement impossible.")
      setMessage(text ? { ok: r.ok, text } : null)
      router.refresh()
    })

  const visible = plan ? plan.data.actions.filter((a) => (plan.status === "proposed" ? !removed.includes(a.angle) : !a.removed)) : []
  const doneCount = visible.filter((a) => a.executedAt || a.outcome).length
  // L151 : les choix « Il a répondu / Rendez-vous pris / Client gagné » apparaissent une seule fois, sur la première ligne manuelle.
  const answerAngle = visible.find((a) => a.kind === "manual")?.angle

  return (
    <div id="plan" className="flex scroll-mt-20 flex-col gap-3">
      {view.paused ? (
        <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm font-semibold text-foreground">
          Flow est en pause : rien n&apos;est envoyé ni publié.
        </p>
      ) : null}
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-foreground" : "text-sm font-semibold text-destructive"}>
          {message.text}
        </p>
      ) : null}

      {plan?.status === "skipped" ? <p className="text-sm text-muted-foreground">Pas de plan cette semaine. Un nouveau arrive lundi.</p> : null}

      {plan && plan.status !== "skipped" ? (
        <section aria-labelledby="flow-plan-title" className={flowCardClass}>
          <h2 id="flow-plan-title" className="text-lg font-semibold text-foreground">
            {plan.status === "proposed" ? "Voici mon plan pour cette semaine" : getFlowPack().home.page.planTitle(doneCount, visible.length)}
          </h2>
          {plan.status === "validated" ? (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${visible.length ? Math.round((doneCount / visible.length) * 100) : 0}%` }} />
            </div>
          ) : null}
          <p className="mt-2 text-sm text-muted-foreground">Objectif : {plan.data.goal}</p>
          {plan.data.exhausted ? (
            <p className="mt-2 text-sm text-muted-foreground">Je vous ai déjà proposé toutes mes idées : je reprends ce qui a marché.</p>
          ) : null}
          <ul className="mt-2 flex flex-col">
            {visible.map((a) => (
              <li key={a.angle} className="border-b border-border py-2 last:border-b-0">
                <p className="flex items-start gap-2 text-base text-foreground">
                  {plan.status === "validated" ? (
                    <span
                      aria-label={a.executedAt || a.outcome ? "Fait" : "À faire"}
                      className={cn("mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border", a.executedAt || a.outcome ? "border-primary bg-primary text-primary-foreground" : "border-border")}
                    >
                      {a.executedAt || a.outcome ? <Check className="size-3.5" aria-hidden="true" /> : null}
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    {a.isNew ? "Nouvelle idée : " : ""}
                    {a.title}
                  </span>
                </p>
                {editing ? (
                  <button type="button" className={btnOutline} onClick={() => setRemoved((r) => [...r, a.angle])}>
                    Retirer
                  </button>
                ) : null}
                {plan.status === "validated" && a.kind === "manual" && a.angle === answerAngle ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {a.outcome ? <span className="text-sm font-semibold text-primary">{RESULT_LABEL[a.outcome]}</span> : null}
                    {RESULTS.map(([key, label]) => (
                      <button key={key} type="button" disabled={pending} className={btnOutline} onClick={() => run(() => markOutcomeAction(plan.id, a.angle, key))}>
                        {label}
                      </button>
                    ))}
                  </div>
                ) : a.outcome ? (
                  <p className="text-sm font-semibold text-primary">{RESULT_LABEL[a.outcome]}</p>
                ) : null}
                {plan.status === "validated" && a.kind === "instagram" ? (
                  <Link href={withTenant("/admin/flow/instagram/nouvelle", tenant)} className="flex min-h-11 items-center text-sm font-semibold text-primary underline">
                    Préparer une publication
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
          {plan.status === "proposed" ? (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button type="button" disabled={pending || visible.length === 0} className={btnPrimary} onClick={() => run(() => validatePlanAction(plan.id, removed))}>
                Je valide
              </button>
              <button
                type="button"
                disabled={pending}
                className={btnOutline}
                aria-pressed={editing}
                onClick={() => {
                  if (editing) setRemoved([])
                  setEditing(!editing)
                }}
              >
                {editing ? "Tout remettre" : "Modifier"}
              </button>
              <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => skipPlanAction(plan.id))}>
                Pas cette semaine
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {view.mission ? <MissionRow mission={view.mission} planId={plan && plan.status !== "skipped" ? plan.id : null} tenant={tenant} /> : null}

      {view.offerAuto ? (
        <section className={flowCardClass}>
          <p className="text-base text-foreground">Voulez-vous que Flow s&apos;occupe de ces actions ?</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => answerAutoOfferAction(true))}>
              {getFlowPack().home.modeLabel.auto}
            </button>
            <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => answerAutoOfferAction(false))}>
              {getFlowPack().home.modeLabel.ask}
            </button>
          </div>
        </section>
      ) : null}

      {view.needsSearch ? (
        <section className={flowCardClass}>
          <p className="text-base text-foreground">Je n&apos;ai encore personne à contacter pour ce plan. Lancez une recherche de prospects.</p>
          <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnOutline}>
            Lancer une recherche
          </Link>
        </section>
      ) : null}

      {plan && view.waitingEmails > 0 ? (
        <section className={flowCardClass}>
          <p className="text-base text-foreground">
            {view.waitingEmails > 1 ? `${view.waitingEmails} e-mails de prospection sont prêts` : "1 e-mail de prospection est prêt"}, avec une
            relance 5 jours après.
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => approveOutreachAction(plan.id))}>
              Envoyer ces e-mails
            </button>
            <Link href={withTenant("/admin/flow/reglages", tenant)} className={btnOutline}>
              Voir le message
            </Link>
          </div>
        </section>
      ) : null}

      {view.followUpsDue.map((f) => (
        <section key={f.id} className={flowCardClass}>
          <p className="text-base text-foreground">Relance prévue : {f.name}</p>
          <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => markRepliedAction(f.id))}>
            Il m&apos;a répondu
          </button>
        </section>
      ))}

      {view.review ? <p className={flowCardClass}>{view.review}</p> : null}
    </div>
  )
}
