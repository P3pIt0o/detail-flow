"use client"

import { useState, useTransition } from "react"
import { saveCoachSettingsAction } from "@/app/admin/(dashboard)/coach-actions"
import {
  COACH_CHANNEL_LABELS,
  COACH_CHANNELS,
  COACH_HOURS,
  COACH_LEVEL_LABELS,
  COACH_LEVELS,
  COACH_THEME_LABELS,
  COACH_THEMES,
  OWNER_ONLY_THEMES,
  type CoachChannel,
  type CoachLevel,
  type CoachPreferences,
  type CoachTheme,
} from "@/lib/coach/types"

const row = "flex min-h-12 items-center justify-between gap-3 border-b border-border py-2"
const select = "h-11 rounded-lg border border-border bg-background px-3 text-sm text-foreground"

/**
 * L110 — réglages du conseil du jour (par personne). Enregistré avec le
 * bouton, effet immédiat : la carte et l'envoi du matin relisent ces valeurs.
 */
export function CoachSettings({ initial, isEmployee }: { initial: CoachPreferences; isEmployee: boolean }) {
  const [enabled, setEnabled] = useState(initial.enabled)
  const [level, setLevel] = useState<CoachLevel>(initial.level ?? "debutant")
  const [channel, setChannel] = useState<CoachChannel>(initial.channel ?? "none")
  const [hour, setHour] = useState<number>(initial.hour)
  const [disabled, setDisabled] = useState<CoachTheme[]>(initial.disabledThemes)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const themes = COACH_THEMES.filter((t) => !(isEmployee && OWNER_ONLY_THEMES.includes(t)))
  const toggleTheme = (t: CoachTheme) => setDisabled((d) => (d.includes(t) ? d.filter((x) => x !== t) : [...d, t]))

  const save = () =>
    start(async () => {
      setMessage(null)
      const r = await saveCoachSettingsAction({ enabled, level, channel, hour, disabledThemes: disabled })
      setMessage(r.ok ? { ok: true, text: "Réglages enregistrés." } : { ok: false, text: r.error })
    })

  return (
    <div className="max-w-3xl rounded-2xl border border-border bg-card p-4 sm:p-6">
      <label className={row}>
        <span className="text-base font-semibold text-foreground">Conseil du jour</span>
        <span className="flex items-center gap-2 text-sm font-semibold text-primary">
          {enabled ? "Activé" : "Désactivé"}
          <input type="checkbox" className="size-5 accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        </span>
      </label>
      <p className="py-2 text-sm text-muted-foreground text-pretty">
        Une suggestion courte chaque jour sur l&apos;écran « Aujourd&apos;hui », adaptée à votre activité.
      </p>

      <fieldset disabled={!enabled} className="disabled:opacity-60">
        <label className={row}>
          <span className="text-sm text-foreground">Envoi du matin</span>
          <select className={select} value={channel} onChange={(e) => setChannel(e.target.value as CoachChannel)}>
            {COACH_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {COACH_CHANNEL_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label className={row}>
          <span className="text-sm text-foreground">Heure d&apos;envoi</span>
          <select className={select} value={hour} onChange={(e) => setHour(Number(e.target.value))}>
            {COACH_HOURS.map((h) => (
              <option key={h} value={h}>
                {h} h
              </option>
            ))}
          </select>
        </label>
        <label className={row}>
          <span className="text-sm text-foreground">Mon niveau</span>
          <select className={select} value={level} onChange={(e) => setLevel(e.target.value as CoachLevel)}>
            {COACH_LEVELS.map((l) => (
              <option key={l} value={l}>
                {COACH_LEVEL_LABELS[l]}
              </option>
            ))}
          </select>
        </label>

        <p className="pt-3 text-sm text-muted-foreground">Thèmes</p>
        <div className="flex flex-col gap-1 py-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
          {themes.map((t) => (
            <label key={t} className="flex min-h-11 items-center gap-2 text-sm text-foreground">
              <input type="checkbox" className="size-5 accent-primary" checked={!disabled.includes(t)} onChange={() => toggleTheme(t)} />
              {COACH_THEME_LABELS[t]}
            </label>
          ))}
        </div>
      </fieldset>

      <button
        type="button"
        onClick={save}
        disabled={pending}
        className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-all hover:brightness-110 disabled:opacity-60 sm:w-auto"
      >
        Enregistrer
      </button>
      {message ? (
        <p role="status" className={message.ok ? "mt-2 text-sm text-muted-foreground" : "mt-2 text-sm text-destructive"}>
          {message.text}
        </p>
      ) : null}
    </div>
  )
}
