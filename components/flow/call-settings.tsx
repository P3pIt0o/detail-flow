"use client"

import { useState, useTransition } from "react"
import { saveFlowSettingsAction, setFlowQuestionRetiredAction } from "@/app/admin/(dashboard)/flow/actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import type { FlowQuestion, FlowSettings } from "@/lib/flow/calls"
import { getFlowPack } from "@/lib/flow/pack"
import { MessagePreview } from "./message-preview"

export function FlowCallSettings({
  settings,
  eachAvailable,
  smsOnly = true,
  preview,
}: {
  settings: FlowSettings
  eachAvailable: boolean
  /** L136 — aucun service d'appel branché : le pro reçoit un SMS. */
  smsOnly?: boolean
  /** L136 — texte exact du SMS reçu par le pro. */
  preview?: string
}) {
  const pack = getFlowPack().calls
  const t = pack.settings
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const save = (formData: FormData) =>
    start(async () => {
      const res = await saveFlowSettingsAction(formData)
      setStatus({ ok: res.ok, text: (res.ok ? res.message : res.error) ?? "" })
    })

  const restore = (q: FlowQuestion) =>
    start(async () => {
      const res = await setFlowQuestionRetiredAction(q, false)
      if (!res.ok) setStatus({ ok: false, text: res.error ?? "" })
    })

  const silenced = (Object.keys(pack.shortLabels) as FlowQuestion[])
    .map((q) => ({
      q,
      state: settings.retired.includes(q) ? t.autoNo : settings.autoAnswers[q] === "yes" ? t.autoYes : settings.autoAnswers[q] === "no" ? t.autoNo : null,
    }))
    .filter((x) => x.state)

  return (
    <section aria-labelledby="flow-settings-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="flow-settings-title" className="text-base font-semibold text-foreground">
        {t.title}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{pack.explain({ mode: settings.mode, smsOnly })}</p>
      {preview ? <MessagePreview label={pack.seeMessage} message={preview} /> : null}
      <form action={save} className="mt-3 flex flex-col gap-3">
        <label className="flex min-h-11 items-center gap-3 text-base text-foreground">
          <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="size-5" />
          {t.enabled}
        </label>
        <fieldset className="flex flex-col gap-2">
          <label className="flex min-h-11 flex-wrap items-center gap-3 text-base text-foreground">
            <input type="radio" name="mode" value="daily" defaultChecked={settings.mode === "daily"} className="size-5" />
            {t.daily}
            <input
              type="time"
              name="callTime"
              step={1800}
              defaultValue={settings.callTime}
              required
              className="min-h-11 rounded-lg border border-border bg-background px-3 font-semibold tabular-nums"
            />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-base text-foreground has-[:disabled]:text-muted-foreground">
            <input
              type="radio"
              name="mode"
              value="each"
              defaultChecked={settings.mode === "each"}
              disabled={!eachAvailable}
              aria-describedby={eachAvailable ? undefined : "flow-each-unavailable"}
              className="size-5"
            />
            {t.each}
          </label>
          {eachAvailable ? null : (
            <p id="flow-each-unavailable" className="text-sm text-muted-foreground">
              {t.eachUnavailable}
            </p>
          )}
        </fieldset>
        <p className="text-sm text-muted-foreground">{t.phoneNote}</p>
        {status ? (
          <p role="status" className={status.ok ? "text-sm text-primary" : "text-sm text-destructive"}>
            {status.text}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={btnPrimary}>
          {t.save}
        </button>
      </form>

      {silenced.length > 0 ? (
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-foreground">{t.retiredTitle}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {silenced.map(({ q, state }) => (
              <li key={q} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base text-foreground">
                  {pack.shortLabels[q]} <span className="text-sm text-muted-foreground">· {state}</span>
                </span>
                <button type="button" disabled={pending} onClick={() => restore(q)} className={btnOutline}>
                  {t.restore}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
