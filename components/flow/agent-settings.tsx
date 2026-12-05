"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import {
  saveAutomationKnobAction,
  saveAutomationModeAction,
  saveReviewDelayAction,
  setFlowPauseAction,
} from "@/app/admin/(dashboard)/flow/reglages/actions"
import { markRepliedAction } from "@/app/admin/(dashboard)/flow/plan-actions"
import { saveFlowServiceFollowupAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"

const MODE_LABELS = [
  ["auto", "Flow s'en occupe"],
  ["ask", "Flow me demande avant"],
  ["off", "Désactivé"],
] as const

export type SettingsRowView = {
  key: string
  label: string
  sentence: string
  mode: string
  knobLabel: string
  knob: number
  options: Array<{ value: number; label: string }>
  example: { text: string; html?: string }
  note: string | null
}

export type SentView = { id: number; name: string; email: string; status: string; replied: boolean }

const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"
const cardClass = "flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"

/** L137 — un seul écran : trois choix, une phrase, « Voir le message » et un réglage par ligne. */
export function AgentSettingsScreen({
  paused,
  rows,
  services,
  choices,
  sent,
  followups,
}: {
  paused: boolean
  rows: SettingsRowView[]
  services: Array<{ id: number; name: string; months: number | null }>
  choices: number[]
  sent: SentView[]
  followups: Array<{ id: number; name: string; date: string }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn()
      setError(r.ok ? null : (r.error ?? r.message ?? "Enregistrement impossible."))
      router.refresh()
    })

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="text-base font-semibold text-destructive">
          {error}
        </p>
      ) : null}
      <section className={cardClass}>
        <h2 className="text-base font-semibold text-foreground">Mettre Flow en pause (vacances)</h2>
        <p className="text-sm text-muted-foreground">
          {paused ? "Flow est en pause : rien n'est envoyé ni publié." : "En pause, rien n'est envoyé ni publié, même ce qui était en attente."}
        </p>
        <button type="button" role="switch" aria-checked={paused} disabled={pending} className={btnOutline} onClick={() => run(() => setFlowPauseAction(!paused))}>
          {paused ? "Reprendre" : "Activer la pause"}
        </button>
      </section>

      {rows.map((row) => (
        <section key={row.key} className={cardClass}>
          <h2 className="text-base font-semibold text-foreground">{row.label}</h2>
          <p className="text-sm text-muted-foreground">{row.sentence}</p>
          {row.note ? <p className="text-sm text-destructive">{row.note}</p> : null}
          <fieldset className="flex flex-wrap gap-2" disabled={pending}>
            <legend className="sr-only">{row.label}</legend>
            {MODE_LABELS.map(([mode, label]) => (
              <label
                key={mode}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-3 text-sm font-medium text-foreground focus-within:ring-2 focus-within:ring-ring",
                  row.mode === mode && "border-primary bg-primary text-primary-foreground",
                )}
              >
                <input type="radio" className="sr-only" name={`mode-${row.key}`} checked={row.mode === mode} onChange={() => run(() => saveAutomationModeAction(row.key, mode))} />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
            {row.knobLabel}
            <select
              className={selectClass}
              disabled={pending}
              value={row.knob}
              onChange={(e) => {
                const value = Number(e.target.value)
                const knob = { prospecting: "perDay", followups: "idleMonths", weather: "slots", instagram: "postDay", plan: "planHour" }[row.key]
                run(() => (knob ? saveAutomationKnobAction(knob, value) : saveReviewDelayAction(value)))
              }}
            >
              {row.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Voir le message</summary>
            <p className="whitespace-pre-line rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground">{row.example.text}</p>
            {row.example.html ? (
              <iframe title={`Aperçu : ${row.label}`} sandbox="" srcDoc={row.example.html} className="mt-2 h-96 w-full rounded-xl border border-border bg-white" />
            ) : null}
          </details>
          {row.key === "followups" && services.length > 0 ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Délai par prestation</summary>
              {services.map((s) => (
                <label key={s.id} className="flex min-h-12 items-center justify-between gap-3 text-sm text-foreground">
                  <span className="min-w-0 truncate">{s.name}</span>
                  <select
                    className={selectClass}
                    disabled={pending}
                    value={s.months ?? ""}
                    onChange={(e) => run(() => saveFlowServiceFollowupAction(s.id, e.target.value === "" ? null : Number(e.target.value)))}
                  >
                    <option value="">Jamais</option>
                    {choices.map((c) => (
                      <option key={c} value={c}>
                        {c} mois
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </details>
          ) : null}
        </section>
      ))}

      {followups.length > 0 ? (
        <section id="relances" className={cn(cardClass, "scroll-mt-20")}>
          <h2 className="text-base font-semibold text-foreground">Relances clients envoyées</h2>
          {followups.map((f) => (
            <p key={f.id} className="flex justify-between gap-3 border-b border-border py-2 text-sm text-foreground last:border-b-0">
              <span className="min-w-0 truncate">{f.name}</span>
              <span className="shrink-0 text-muted-foreground">{f.date}</span>
            </p>
          ))}
        </section>
      ) : null}

      {sent.length > 0 ? (
        <section id="envois" className={cn(cardClass, "scroll-mt-20")}>
          <h2 className="text-base font-semibold text-foreground">E-mails de prospection</h2>
          {sent.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{s.name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {s.email} · {s.status}
                </p>
              </div>
              {s.replied ? (
                <span className="text-sm font-semibold text-primary">A répondu</span>
              ) : (
                <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => markRepliedAction(s.id))}>
                  Il m&apos;a répondu
                </button>
              )}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  )
}
