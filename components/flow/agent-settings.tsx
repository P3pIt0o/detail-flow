"use client"

import { useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import { PROSPECTING_SOON } from "@/lib/flow/agent/settings"
import {
  saveAutomationKnobAction,
  saveAutomationModeAction,
  saveProductsModeAction,
  saveReviewDelayAction,
  setFlowPauseAction,
} from "@/app/admin/(dashboard)/flow/reglages/actions"
import { gapSettingsAction } from "@/app/admin/(dashboard)/flow/point-actions"
import { markRepliedAction } from "@/app/admin/(dashboard)/flow/plan-actions"
import { saveFlowServiceFollowupAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { FlowSheet } from "./flow-ui"

const MODES = ["auto", "ask", "off"] as const
type Mode = (typeof MODES)[number]

/** Une phrase par choix (L151 : trois choix en boutons radio, une phrase chacun). */
const MODE_SENTENCE: Record<Mode, string> = {
  auto: "Flow le fait tout seul, sans vous déranger. Vous retrouvez ce qui a été fait dans « Cette semaine ».",
  ask: "Flow prépare, puis vous demande avant chaque envoi.",
  off: "Flow ne fait rien et ne vous le propose plus.",
}

/** L153 — les produits n'envoient rien : Flow prévient seulement. */
const PRODUCT_SENTENCE: Record<Mode, string> = {
  auto: "Flow vous prévient quand un produit part vite ou va manquer. Rien n'est commandé.",
  ask: "Flow vous prévient quand un produit part vite ou va manquer. Rien n'est commandé.",
  off: "Flow ne suit plus vos produits et ne vous prévient plus.",
}

const KNOB_OF: Record<string, string | undefined> = { prospecting: "perDay", followups: "idleMonths", weather: "slots", instagram: "postDay", plan: "planHour" }

export type SettingsRowView = {
  key: string
  label: string
  sentence: string
  mode: string
  knobLabel: string
  knob: number
  options: Array<{ value: number; label: string }>
  example: { text: string; html?: string }
  /** Adresse d'envoi pas prête : pastille « Bientôt », choix désactivés. */
  soon?: boolean
  note: string | null
  /** L153 — limites en une ligne courte. */
  limits?: string
  /** L153 — second réglage chiffré (relances au rythme du client). */
  extra?: { key: string; label: string; value: number; options: Array<{ value: number; label: string }> }
  /** L153 — « Enregistrer » vaut accord même sans changer de position. */
  confirm?: boolean
}

export type SentView = { id: number; name: string; email: string; status: string; replied: boolean }

const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"
const cardClass = "flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
const BADGE_COLOR: Record<string, string> = {
  auto: "bg-emerald-500/15 text-emerald-500",
  ask: "bg-sky-500/15 text-sky-500",
  off: "bg-muted text-muted-foreground",
  soon: "bg-amber-500/15 text-amber-600",
}

function Badge({ kind }: { kind: "auto" | "ask" | "off" | "soon" }) {
  return <span className={cn("shrink-0 rounded-full px-3 py-1 text-sm font-semibold", BADGE_COLOR[kind])}>{getFlowPack().home.badge[kind]}</span>
}

/** L151 — « Ce que Flow fait pour moi » : une ligne par automatisation, un toucher ouvre la feuille du bas. */
export function AgentSettingsScreen({
  paused,
  rows,
  services,
  choices,
  sent,
  followups,
  journal = [],
  children,
}: {
  /** L153 — carte « jours creux », placée entre les lignes et le journal. */
  children?: ReactNode
  /** L153 — journal unique « Ce que Flow a fait » (masqué s'il est vide). */
  journal?: Array<{ date: string; text: string }>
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
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open = rows.find((r) => r.key === openKey) ?? null

  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn()
      setError(r.ok ? null : (r.error ?? r.message ?? "Enregistrement impossible."))
      router.refresh()
    })

  return (
    <div className="flex flex-col gap-4">
      <p className="text-base text-muted-foreground">
        Voici ce que Flow fait pour vous. Touchez une ligne pour choisir : tout seul, avec votre accord, ou pas du tout.
      </p>
      {error && !open ? (
        <p role="alert" className="text-base font-semibold text-destructive">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        role="switch"
        aria-checked={paused}
        disabled={pending}
        onClick={() => run(() => setFlowPauseAction(!paused))}
        className="flex min-h-14 w-full items-center justify-between gap-3 border-y border-border py-2 text-left"
      >
        <span className="min-w-0">
          <span className="block text-base font-semibold text-foreground">Mettre Flow en pause (vacances)</span>
          <span className="block text-sm text-muted-foreground">
            {paused ? "Flow est en pause : rien n'est envoyé ni publié." : "En pause, rien n'est envoyé ni publié."}
          </span>
        </span>
        <span aria-hidden="true" className={cn("relative inline-block h-6 w-10 shrink-0 rounded-full transition-colors", paused ? "bg-primary" : "bg-muted")}>
          <span className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", paused ? "left-[18px]" : "left-0.5")} />
        </span>
      </button>

      <ul className="flex flex-col divide-y divide-border border-b border-border">
        {rows.map((row) => (
          <li key={row.key}>
            <button type="button" onClick={() => { setError(null); setOpenKey(row.key) }} className="flex min-h-16 w-full items-center gap-3 py-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-foreground">{row.label}</span>
                <span className="block text-sm text-muted-foreground">{row.soon ? PROSPECTING_SOON : (row.limits ?? row.sentence)}</span>
              </span>
              <Badge kind={row.soon ? "soon" : (row.mode as Mode)} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      {open ? (
        <RowSheet
          key={open.key}
          row={open}
          pending={pending}
          services={services}
          choices={choices}
          error={error}
          onClose={() => setOpenKey(null)}
          onSave={(mode, knob, extra) =>
            start(async () => {
              if (!open.soon && (mode !== open.mode || open.confirm)) {
                const r =
                  open.key === "gaps"
                    ? await gapSettingsAction({ mode })
                    : open.key === "products"
                      ? await saveProductsModeAction(mode)
                      : await saveAutomationModeAction(open.key, mode)
                if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
              }
              if (knob !== open.knob) {
                const key = KNOB_OF[open.key]
                const r = await (open.key === "gaps" ? gapSettingsAction({ perWeek: knob }) : key ? saveAutomationKnobAction(key, knob) : saveReviewDelayAction(knob))
                if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
              }
              if (open.extra && extra !== open.extra.value) {
                const r = await saveAutomationKnobAction(open.extra.key, extra)
                if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
              }
              setError(null)
              setOpenKey(null)
              router.refresh()
            })
          }
        />
      ) : null}

      {children}

      {journal.length > 0 ? (
        <section id="journal" className={cn(cardClass, "scroll-mt-20")}>
          <h2 className="text-base font-semibold text-foreground">Ce que Flow a fait</h2>
          {journal.map((j, i) => (
            <p key={i} className="border-b border-border py-2 text-sm text-foreground last:border-b-0">
              {j.text}
              <span className="block text-muted-foreground">{j.date}</span>
            </p>
          ))}
        </section>
      ) : null}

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

/** Feuille du bas : explication, trois choix en radio, un réglage, « Voir le message qui part », « Enregistrer ». */
function RowSheet({
  row,
  pending,
  services,
  choices,
  error,
  onClose,
  onSave,
}: {
  row: SettingsRowView
  pending: boolean
  services: Array<{ id: number; name: string; months: number | null }>
  choices: number[]
  error: string | null
  onClose: () => void
  onSave: (mode: Mode, knob: number, extra: number) => void
}) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>(row.mode as Mode)
  const [knob, setKnob] = useState(row.knob)
  const [extra, setExtra] = useState(row.extra?.value ?? 0)
  const [local, start] = useTransition()
  const locked = Boolean(row.soon)
  return (
    <FlowSheet open onClose={onClose} label={row.label}>
      <div className="flex flex-col gap-3">
        <h2 className="pr-10 text-xl font-bold text-foreground">{row.label}</h2>
        <p className="text-base text-muted-foreground">{row.sentence}</p>
        {locked ? <p className="text-base font-semibold text-foreground">{PROSPECTING_SOON}</p> : null}
        {!locked && row.note ? <p className="text-sm text-muted-foreground">{row.note}</p> : null}

        <fieldset className="flex flex-col gap-2" disabled={pending || locked}>
          <legend className="sr-only">{row.label}</legend>
          {MODES.map((m) => (
            <label
              key={m}
              className={cn(
                "flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border border-border p-3 focus-within:ring-2 focus-within:ring-ring",
                mode === m && "border-primary",
                locked && "opacity-60",
              )}
            >
              <input type="radio" className="mt-1 size-5 accent-primary" name={`mode-${row.key}`} checked={mode === m} onChange={() => setMode(m)} />
              <span className="min-w-0">
                <span className="block text-base font-semibold text-foreground">{getFlowPack().home.modeLabel[m]}</span>
                <span className="block text-sm text-muted-foreground">{(row.key === "products" ? PRODUCT_SENTENCE : MODE_SENTENCE)[m]}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {row.options.length > 0 ? (
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
            {row.knobLabel}
            <select className={selectClass} disabled={pending || locked} value={knob} onChange={(e) => setKnob(Number(e.target.value))}>
              {row.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {row.extra ? (
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
            {row.extra.label}
            <select className={selectClass} disabled={pending || locked} value={extra} onChange={(e) => setExtra(Number(e.target.value))}>
              {row.extra.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {row.example.text ? (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Voir le message qui part</summary>
            <p className="whitespace-pre-line rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground">{row.example.text}</p>
            {row.example.html ? (
              <iframe title={`Aperçu : ${row.label}`} sandbox="" srcDoc={row.example.html} className="mt-2 h-96 w-full rounded-xl border border-border bg-white" />
            ) : null}
          </details>
        ) : null}

        {row.key === "followups" && services.length > 0 ? (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Délai par prestation</summary>
            {services.map((s) => (
              <label key={s.id} className="flex min-h-12 items-center justify-between gap-3 text-sm text-foreground">
                <span className="min-w-0 truncate">{s.name}</span>
                <select
                  className={selectClass}
                  disabled={pending || local}
                  value={s.months ?? ""}
                  onChange={(e) =>
                    start(async () => {
                      await saveFlowServiceFollowupAction(s.id, e.target.value === "" ? null : Number(e.target.value))
                      router.refresh()
                    })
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
        ) : null}

        {error ? (
          <p role="alert" className="text-base font-semibold text-destructive">
            {error}
          </p>
        ) : null}
        <button type="button" disabled={pending || locked} onClick={() => onSave(mode, knob, extra)} className={cn(btnPrimary, "w-full")}>
          Enregistrer
        </button>
      </div>
    </FlowSheet>
  )
}
