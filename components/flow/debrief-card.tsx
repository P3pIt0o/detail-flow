"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import type { DebriefDuration } from "@/lib/flow/debrief/model"
import { saveDebriefAction, type DebriefResult } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"
import { FlowBadge, flowCardClass } from "./flow-ui"

export type DebriefTexts = {
  title: string
  durationLabel: string
  issueLabel: string
  durations: Record<DebriefDuration, string>
  noIssue: string
  issues: Array<{ key: string; label: string }>
  notePlaceholder: string
  save: string
  noThanks: string
}

const chip = "flex min-h-11 items-center rounded-full border px-4 text-base"
const on = "border-primary bg-primary text-primary-foreground"
const off = "border-border text-foreground"

/**
 * L129 — « Débrief en 20 secondes » : durée, souci (plusieurs choix), note dictée
 * au clavier. Valeurs déjà remplies (comme prévu, aucun souci) : un geste suffit.
 */
export function DebriefCard({
  bookingId,
  texts,
  tenant,
  initial,
  heading,
  initialMinutes = null,
}: {
  bookingId: number
  texts: DebriefTexts
  tenant: string | null
  initial?: { duration: DebriefDuration; issues: string[]; note: string | null } | null
  /** Titre de la visite (point du soir). */
  heading?: string
  /** L141 — temps réellement passé déjà noté. */
  initialMinutes?: number | null
}) {
  const [minutes, setMinutes] = useState(initialMinutes == null ? "" : String(initialMinutes))
  const [duration, setDuration] = useState<DebriefDuration>(initial?.duration ?? "as_planned")
  const [issues, setIssues] = useState<string[]>(initial?.issues ?? [])
  const [note, setNote] = useState(initial?.note ?? "")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Extract<DebriefResult, { ok: true }> | null>(null)
  const [closed, setClosed] = useState(false)
  const [pending, start] = useTransition()

  const toggle = (k: string) => setIssues((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]))

  function save() {
    setError(null)
    start(async () => {
      // Champ laissé vide sans valeur connue (point du soir) : rien n'est effacé.
      const real = minutes.trim() || initialMinutes != null ? { minutes: minutes.trim() } : {}
      const res = await saveDebriefAction(bookingId, { duration, issues, note, ...real })
      if (!res.ok) return setError(res.error)
      setDone(res)
    })
  }

  if (closed) return null

  if (done) {
    return (
      <section aria-label={texts.title} className={cn(flowCardClass, "flex flex-col gap-2")}>
        <p className="font-bold text-foreground">{done.title}</p>
        {done.tip ? (
          <>
            <p className="text-foreground">
              {done.tipPrefix
                ? `${done.tipPrefix}${done.tip.text}`
                : `${done.tip.title} : ${done.tip.text}`}
            </p>
            <p className="text-sm text-muted-foreground">{done.manufacturer}</p>
          </>
        ) : null}
        {done.suggestions.map((s) => (
          <Link key={s.kind} href={withTenant(s.href, tenant)} className={btnPrimary}>
            {s.label}
          </Link>
        ))}
        {done.suggestions.length ? (
          <button type="button" onClick={() => setClosed(true)} className={btnOutline}>
            {done.later || texts.noThanks}
          </button>
        ) : null}
      </section>
    )
  }

  return (
    <section aria-label={texts.title} className={cn(flowCardClass, "flex flex-col gap-2")}>
      <FlowBadge>{texts.title}</FlowBadge>
      {heading ? <p className="text-sm text-muted-foreground">{heading}</p> : null}
      <p className="text-sm text-muted-foreground">{texts.durationLabel}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={texts.durationLabel}>
        {(Object.keys(texts.durations) as DebriefDuration[]).map((d) => (
          <button key={d} type="button" role="radio" aria-checked={duration === d} onClick={() => setDuration(d)} className={cn(chip, duration === d ? on : off)}>
            {texts.durations[d]}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm text-muted-foreground">
        Temps réellement passé (minutes, facultatif)
        <input
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          className="min-h-11 w-32 rounded-xl border border-border bg-background px-3 text-base text-foreground"
        />
      </label>
      <p className="text-sm text-muted-foreground">{texts.issueLabel}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={issues.length === 0} onClick={() => setIssues([])} className={cn(chip, issues.length === 0 ? on : off)}>
          {texts.noIssue}
        </button>
        {texts.issues.map((i) => (
          <button key={i.key} type="button" aria-pressed={issues.includes(i.key)} onClick={() => toggle(i.key)} className={cn(chip, issues.includes(i.key) ? on : off)}>
            {i.label}
          </button>
        ))}
      </div>
      <textarea
        value={note}
        maxLength={500}
        rows={2}
        onChange={(e) => setNote(e.target.value)}
        placeholder={texts.notePlaceholder}
        aria-label={texts.notePlaceholder}
        className="w-full rounded-xl border border-border bg-background p-3 text-base"
      />
      <button type="button" onClick={save} disabled={pending} className={btnPrimary}>
        {texts.save}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}
