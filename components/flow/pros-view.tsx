"use client"

import Link from "next/link"
import { useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Check } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import {
  answerOutreachAction,
  approveOutreachAction,
  markRepliedAction,
  passProspectAction,
  type PlanActionResult,
} from "@/app/admin/(dashboard)/flow/plan-actions"
import { ANSWERS } from "@/lib/flow/agent/missions"
import { getAgentPack } from "@/lib/flow/agent/pack"
import type { AgentView } from "@/lib/flow/agent/view"
import { FlowSheet, flowCardClass } from "./flow-ui"

function Step({
  number,
  done,
  title,
  detail,
  action,
}: {
  number: number
  done: boolean
  title: string
  detail: string
  action: ReactNode
}) {
  return (
    <li className={cn(flowCardClass, "flex items-center gap-3")}>
      <span
        aria-label={done ? "Fait" : `Étape ${number}`}
        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 font-bold text-primary"
      >
        {done ? <Check className="size-5" aria-hidden="true" /> : number}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-foreground">{title}</span>
        <span className="block text-sm text-muted-foreground">{detail}</span>
      </span>
      {action}
    </li>
  )
}

const stepButton = "min-h-11 shrink-0 text-sm font-semibold text-primary"
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** L156 — les 3 étapes des clients pros, dans l'ordre, et les suites (proposition, cercle suivant). */
export function ProsSteps({
  view,
  found,
  tenant,
  copyMessage = null,
}: {
  view: AgentView
  found: number
  tenant: string | null
  /** Adresse d'envoi pas encore prête : le message à copier. */
  copyMessage?: string | null
}) {
  const [copied, setCopied] = useState(false)
  const router = useRouter()
  const [open, setOpen] = useState<"send" | "answers" | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const mission = view.mission
  const plan = view.plan && view.plan.status !== "skipped" ? view.plan : null
  const labels = getAgentPack().mission.answerLabels

  const run = (fn: () => Promise<PlanActionResult>) =>
    start(async () => {
      const r = await fn()
      const text = r.ok ? r.message : (r.error ?? "Enregistrement impossible.")
      setMessage(text ? { ok: r.ok, text } : null)
      router.refresh()
    })

  const noEmail = mission?.noEmailLeads ?? []
  const toAnswer = mission?.toAnswer ?? []
  const toNote = toAnswer.length + view.followUpsDue.length
  const send = view.waitingEmails
    ? plural(view.waitingEmails, "message prêt", "messages prêts")
    : noEmail.length
      ? plural(noEmail.length, "prospect sans e-mail à appeler", "prospects sans e-mail à appeler")
      : copyMessage
        ? "Message à copier et envoyer vous-même"
        : "Aucun message en attente"

  const feedback = message ? (
    <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-foreground" : "text-sm font-semibold text-destructive"}>
      {message.text}
    </p>
  ) : null

  return (
    <section aria-labelledby="flow-steps-title" className="flex flex-col gap-3">
      <h2 id="flow-steps-title" className="text-lg font-semibold text-foreground">
        Vos 3 étapes
      </h2>
      {open === null ? feedback : null}
      <ol className="flex flex-col gap-2">
        <Step
          number={1}
          done={found > 0}
          title="Trouver des prospects"
          detail={found > 0 ? `${plural(found, "trouvé", "trouvés")} autour de vous` : "Aucun prospect pour le moment"}
          action={
            <Link href={withTenant("/admin/flow/prospects", tenant)} className={cn(stepButton, "flex items-center")}>
              {found > 0 ? "Voir" : "Chercher"}
            </Link>
          }
        />
        <Step
          number={2}
          // Faite : plus rien à envoyer et des réponses à noter (donc des messages sont partis).
          done={view.waitingEmails === 0 && noEmail.length === 0 && toNote > 0}
          title="Envoyer les messages préparés"
          detail={send}
          action={
            view.waitingEmails || noEmail.length || mission?.offNote || copyMessage ? (
              <button type="button" className={stepButton} onClick={() => setOpen("send")}>
                {view.waitingEmails || noEmail.length || mission?.offNote ? "Envoyer" : "Voir"}
              </button>
            ) : null
          }
        />
        <Step
          number={3}
          done={false}
          title="Noter les réponses"
          detail={toNote ? plural(toNote, "prospect à noter", "prospects à noter") : "Un toucher suffit, dès qu'on vous répond"}
          action={
            toNote ? (
              <button type="button" className={stepButton} onClick={() => setOpen("answers")}>
                Noter
              </button>
            ) : null
          }
        />
      </ol>

      <FlowSheet open={open === "send"} onClose={() => setOpen(null)} label="Envoyer les messages préparés">
        <div className="flex flex-col gap-3">
          <h2 className="pr-10 text-lg font-semibold text-foreground">Envoyer les messages préparés</h2>
          {feedback}
          {mission?.offNote ? (
            <>
              <p className="text-sm font-semibold text-foreground">{mission.offNote}</p>
              <Link href={withTenant("/admin/flow/reglages#envois", tenant)} className={btnOutline}>
                Réactiver les envois
              </Link>
            </>
          ) : null}
          {plan && view.waitingEmails > 0 ? (
            <>
              <p className="text-base text-foreground">
                {view.waitingEmails > 1 ? `${view.waitingEmails} e-mails de prospection sont prêts` : "1 e-mail de prospection est prêt"}, avec une
                relance 5 jours après.
              </p>
              <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => approveOutreachAction(plan.id))}>
                Envoyer ces e-mails
              </button>
              <Link href={withTenant("/admin/flow/reglages", tenant)} className={btnOutline}>
                Voir le message
              </Link>
            </>
          ) : null}
          {copyMessage ? (
            <>
              <pre className="whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-sm text-foreground">{copyMessage}</pre>
              <button
                type="button"
                className={btnOutline}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(copyMessage)
                    .then(() => setCopied(true))
                    .catch(() => setMessage({ ok: false, text: "Copie impossible : sélectionnez le texte." }))
                }
              >
                {copied ? "Message copié" : "Copier le message"}
              </button>
            </>
          ) : null}
          {noEmail.length > 0 ? (
            <>
              {mission?.noEmailNote ? <p className="text-sm text-foreground">{mission.noEmailNote}</p> : null}
              {noEmail.map((p) => (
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
            </>
          ) : null}
        </div>
      </FlowSheet>

      <FlowSheet open={open === "answers"} onClose={() => setOpen(null)} label="Noter les réponses">
        <div className="flex flex-col gap-3">
          <h2 className="pr-10 text-lg font-semibold text-foreground">Noter les réponses</h2>
          {feedback}
          {toAnswer.map((p) => (
            <div key={p.id} className="flex flex-col gap-1 border-t border-border pt-2">
              <p className="text-sm text-foreground">{p.name} vous a-t-il répondu ?</p>
              <div className="flex flex-wrap gap-2">
                {ANSWERS.map((a) => (
                  <button key={a} type="button" disabled={pending} className={btnOutline} onClick={() => run(() => answerOutreachAction(p.id, a))}>
                    {labels[a]}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {view.followUpsDue.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <p className="text-sm text-foreground">Relance prévue : {f.name}</p>
              <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => markRepliedAction(f.id))}>
                Il m&apos;a répondu
              </button>
            </div>
          ))}
        </div>
      </FlowSheet>

      {mission?.proposal ? (
        <div className={flowCardClass}>
          <p className="text-sm font-semibold text-foreground">Proposition prête à copier</p>
          <pre className="mt-1 whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-sm text-foreground">{mission.proposal}</pre>
          <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnOutline}>
            Fixer un rendez-vous
          </Link>
        </div>
      ) : null}
      {mission?.treated && mission.nextCircle ? (
        <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnPrimary}>
          Chercher {mission.nextCircle}
        </Link>
      ) : null}
    </section>
  )
}
