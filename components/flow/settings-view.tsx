"use client"

import Link from "next/link"
import { useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import {
  applyPresetAction,
  saveAutomationKnobAction,
  saveAutomationModeAction,
  saveReviewDelayAction,
  setFlowPauseAction,
  setLineAction,
} from "@/app/admin/(dashboard)/flow/reglages/actions"
import { markRepliedAction } from "@/app/admin/(dashboard)/flow/plan-actions"
import { saveFlowServiceFollowupAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { PROSPECTING_SOON } from "@/lib/flow/agent/settings"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { LINE_LABELS, LINE_SENTENCES, PRESETS, PRESET_TEXTS, STATE_LABELS, presetSentence, type Line, type LineKey, type Preset } from "@/lib/flow/lines"

export type Knob = {
  /** Clé du réglage Flow ; « review » = délai de la demande d'avis. */
  key: "perDay" | "idleMonths" | "slots" | "postDay" | "planHour" | "review" | "rhythmPerWeek"
  label: string
  value: number
  options: Array<{ value: number; label: string }>
}

export type LineExtra = {
  knob?: Knob
  example?: { text: string; html?: string }
  note?: string | null
  /** Réglages propres à la ligne (jours creux, textes des messages, lien Instagram). */
  node?: ReactNode
  /** L153 — limites d'envoi, visibles sans ouvrir la ligne. */
  limits?: string
  /** L153 — la relance au rythme attend un accord : phrase et bouton « Autoriser ». */
  confirm?: string | null
  /** L153 — réglage affiché sur sa propre ligne, juste en dessous. */
  below?: { knob: Knob; limits: string }
}

export type SentView = { id: number; name: string; email: string; status: string; replied: boolean }
type ActionResult = { ok: boolean; error?: string; message?: string }

const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"
const cardClass = "flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
const PILL: Record<string, string> = {
  auto: "bg-emerald-500/15 text-emerald-500",
  ask: "bg-sky-500/15 text-sky-500",
  off: "bg-muted text-muted-foreground",
  soon: "bg-amber-500/15 text-amber-600",
}

/** Une action serveur, son message et le rafraîchissement : commun à tous les réglages de l'écran. */
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn()
      setError(r.ok ? null : (r.error ?? r.message ?? "Enregistrement impossible."))
      router.refresh()
    })
  return { pending, error, run }
}

const Alert = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="text-sm font-semibold text-destructive">
      {text}
    </p>
  ) : null

function KnobSelect({ knob, disabled, onChange }: { knob: Knob; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
      {knob.label}
      <select className={selectClass} disabled={disabled} value={knob.value} onChange={(e) => onChange(Number(e.target.value))}>
        {knob.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

const saveKnob = (key: Knob["key"], value: number) => (key === "review" ? saveReviewDelayAction(value) : saveAutomationKnobAction(key, value))

/** L156 — délai de rappel de chaque prestation. */
export function ServiceDelays({ services, choices }: { services: Array<{ id: number; name: string; months: number | null }>; choices: number[] }) {
  const { pending, error, run } = useRun()
  if (services.length === 0) return null
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Délai par prestation</summary>
      <Alert text={error} />
      {services.map((s) => (
        <label key={s.id} className="flex min-h-12 items-center justify-between gap-3 text-sm text-foreground">
          <span className="min-w-0 truncate">{s.name}</span>
          <select
            className={selectClass}
            disabled={pending}
            value={s.months ?? ""}
            onChange={(e) =>
              run(() => saveFlowServiceFollowupAction(s.id, e.target.value === "" ? null : Number(e.target.value)))
            }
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
  )
}

function LineRow({ line, extra }: { line: Line; extra: LineExtra }) {
  const { pending, error, run } = useRun()
  const soon = line.soon
  const pill = soon ? "soon" : line.state
  const label = LINE_LABELS[line.key]
  return (
    <li>
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-base font-semibold text-foreground">{label}</span>
          <span className={cn("shrink-0 rounded-full px-3 py-1 text-sm font-semibold", PILL[pill])}>{soon ? "Bientôt" : STATE_LABELS[line.state]}</span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-3 pb-4">
          <p className="text-sm text-muted-foreground">{LINE_SENTENCES[line.key]}</p>
          {soon ? <p className="text-sm font-semibold text-foreground">{line.key === "instagram" ? COMING_SOON : PROSPECTING_SOON}</p> : null}
          {line.locked ? <p className="text-sm font-semibold text-foreground">Non inclus dans votre formule.</p> : null}
          {!soon && !line.locked ? (
            <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl border border-border bg-card p-1">
              {line.choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={line.state === c}
                  disabled={pending}
                  onClick={() => run(() => setLineAction(line.key, c))}
                  className={cn(
                    "min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold",
                    line.state === c ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  {STATE_LABELS[c]}
                </button>
              ))}
            </div>
          ) : null}
          {line.note || extra.note ? <p className="text-sm text-muted-foreground">{line.note ?? extra.note}</p> : null}
          <Alert text={error} />
          {!soon && !line.locked ? (
            <>
              {extra.knob ? <KnobSelect knob={extra.knob} disabled={pending} onChange={(v) => run(() => saveKnob(extra.knob!.key, v))} /> : null}
              {extra.node}
            </>
          ) : null}
          {extra.example ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Voir le message qui part</summary>
              <p className="whitespace-pre-line rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground">{extra.example.text}</p>
              {extra.example.html ? (
                <iframe title={`Aperçu : ${label}`} sandbox="" srcDoc={extra.example.html} className="mt-2 h-96 w-full rounded-xl border border-border bg-white" />
              ) : null}
            </details>
          ) : null}
        </div>
      </details>
      {extra.limits && !soon && !line.locked ? <p className="pb-3 text-sm text-muted-foreground">{extra.limits}</p> : null}
      {extra.confirm ? (
        <div className="flex flex-col items-start gap-2 pb-3">
          <p className="text-sm font-semibold text-foreground">{extra.confirm}</p>
          <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => setLineAction(line.key, "auto"))}>
            Autoriser
          </button>
          <Alert text={error} />
        </div>
      ) : null}
      {extra.below ? (
        <div className="border-t border-border py-2">
          <KnobSelect knob={extra.below.knob} disabled={pending} onChange={(v) => run(() => saveKnob(extra.below!.knob.key, v))} />
          <p className="text-sm text-muted-foreground">{extra.below.limits}</p>
        </div>
      ) : null}
    </li>
  )
}

/** L156 — « Comment Flow travaille » : 3 modes, puis une ligne par fonction, puis la pause vacances. */
export function SettingsLines({
  lines,
  preset,
  custom,
  paused,
  extras,
}: {
  lines: Line[]
  preset: Preset | null
  custom: LineKey[]
  paused: boolean
  extras: Partial<Record<LineKey, LineExtra>>
}) {
  const { pending, error, run } = useRun()
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="flow-presets" className="flex flex-col gap-2">
        <h2 id="flow-presets" className="text-lg font-semibold text-foreground">
          Comment Flow travaille
        </h2>
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={preset === p}
            disabled={pending}
            onClick={() => run(() => applyPresetAction(p))}
            className={cn("rounded-2xl border border-border p-4 text-left", preset === p && "border-primary bg-primary/10")}
          >
            <span className="block text-base font-semibold text-foreground">
              {PRESET_TEXTS[p].title}
              {PRESET_TEXTS[p].advised ? <span className="ml-2 rounded-md bg-primary px-2 py-0.5 text-sm text-primary-foreground">Conseillé</span> : null}
            </span>
            <span className="block text-sm text-muted-foreground">{presetSentence(p, lines.some((l) => l.key === "instagram" && l.soon))}</span>
          </button>
        ))}
        {custom.length > 0 && preset ? (
          <p className="text-sm text-muted-foreground">
            Réglé à votre façon : {custom.map((k) => LINE_LABELS[k]).join(", ")}. Ces lignes gardent votre choix.
          </p>
        ) : null}
        <Alert text={error} />
      </section>

      <details open className="border-t border-border">
        <summary className="flex min-h-14 cursor-pointer items-center text-base font-semibold text-primary">Personnaliser ligne par ligne</summary>
        <ul className="flex flex-col divide-y divide-border">
          {lines.map((line) => (
            <LineRow key={line.key} line={line} extra={extras[line.key] ?? {}} />
          ))}
        </ul>
      </details>

      <button
        type="button"
        role="switch"
        aria-checked={paused}
        disabled={pending}
        onClick={() => run(() => setFlowPauseAction(!paused))}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-left"
      >
        <span className="min-w-0">
          <span className="block text-base font-semibold text-foreground">Pause vacances</span>
          <span className="block text-sm text-muted-foreground">
            {paused ? "Flow est en pause : rien n'est envoyé ni publié." : "En pause, rien n'est envoyé ni publié."}
          </span>
        </span>
        <span aria-hidden="true" className={cn("relative inline-block h-6 w-10 shrink-0 rounded-full transition-colors", paused ? "bg-primary" : "bg-muted")}>
          <span className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", paused ? "left-[18px]" : "left-0.5")} />
        </span>
      </button>
    </div>
  )
}

const GOAL_MODES = ["auto", "ask", "off"] as const

/** Objectif de la semaine des clients pros (proposé, validé seul, ou arrêté) et son heure. */
export function WeeklyGoalSetting({ label, sentence, mode, knob }: { label: string; sentence: string; mode: string; knob: Knob }) {
  const { pending, error, run } = useRun()
  return (
    <section className={cardClass}>
      <h2 className="text-base font-semibold text-foreground">{label}</h2>
      <p className="text-sm text-muted-foreground">{sentence}</p>
      <select aria-label={label} className={selectClass} disabled={pending} value={mode} onChange={(e) => run(() => saveAutomationModeAction("plan", e.target.value))}>
        {GOAL_MODES.map((m) => (
          <option key={m} value={m}>
            {STATE_LABELS[m]}
          </option>
        ))}
      </select>
      <KnobSelect knob={knob} disabled={pending} onChange={(v) => run(() => saveKnob(knob.key, v))} />
      <Alert text={error} />
    </section>
  )
}

/** Ce qui est parti : relances clients et e-mails de prospection (ancres `#relances` et `#envois`). */
export function SentLists({ followups, sent }: { followups: Array<{ id: number; name: string; date: string }>; sent: SentView[] }) {
  const { pending, error, run } = useRun()
  return (
    <>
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
          <Alert text={error} />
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
    </>
  )
}

export function SettingsLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex min-h-11 items-center text-sm font-semibold text-primary underline">
      {children}
    </Link>
  )
}
