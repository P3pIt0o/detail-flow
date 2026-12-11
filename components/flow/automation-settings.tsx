"use client"

import { useState, useTransition } from "react"
import { saveFlowServiceFollowupAction, saveFlowSettingAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { MessagePreview } from "./message-preview"

type Settings = { weatherEnabled: boolean; followupsEnabled: boolean; followupsAutoSend: boolean }
/** `proposed` : délai d'office jamais choisi, qui attend l'accord même en envoi automatique. */
type Service = { id: number; name: string; months: number | null; proposed?: boolean }

const rowClass = "flex min-h-14 items-center justify-between gap-3 border-b border-border py-2"
const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"

/**
 * Réglages de Flow (L130) : valeurs déjà remplies, chaque choix est
 * enregistré aussitôt. Rien à paramétrer pour commencer.
 */
export function AutomationSettings({
  initial,
  services,
  choices,
  previews,
}: {
  initial: Settings
  services: Service[]
  choices: number[]
  /** L136 — textes exacts des messages envoyés (prénom d'exemple). */
  previews?: { weather: string; followup: string }
}) {
  const explain = getAutomationPack().explain
  const [settings, setSettings] = useState(initial)
  const [months, setMonths] = useState<Record<number, number | null>>(() => Object.fromEntries(services.map((s) => [s.id, s.months])))
  const [proposed, setProposed] = useState<number[]>(() => services.filter((s) => s.proposed).map((s) => s.id))
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const save = (fn: () => Promise<{ ok: boolean; message?: string }>, rollback: () => void) =>
    start(async () => {
      const r = await fn()
      if (r.ok) {
        setError(null)
      } else {
        rollback()
        setError(r.message ?? "Enregistrement impossible.")
      }
    })

  const toggle = (key: "weather" | "followups" | "autoSend", field: keyof Settings, value: boolean) => {
    const before = settings[field]
    setSettings((s) => ({ ...s, [field]: value }))
    save(() => saveFlowSettingAction(key, value), () => setSettings((s) => ({ ...s, [field]: before })))
  }

  const setDelay = (serviceId: number, value: number | null) => {
    const before = months[serviceId] ?? null
    const wasProposed = proposed.includes(serviceId)
    setMonths((m) => ({ ...m, [serviceId]: value }))
    setProposed((p) => p.filter((id) => id !== serviceId))
    save(
      () => saveFlowServiceFollowupAction(serviceId, value),
      () => {
        setMonths((m) => ({ ...m, [serviceId]: before }))
        if (wasProposed) setProposed((p) => [...p, serviceId])
      },
    )
  }

  const onOff = (label: string, key: "weather" | "followups" | "autoSend", field: keyof Settings, on: string, off: string) => (
    <div className={rowClass}>
      <label htmlFor={`flow-${key}`} className="text-base text-foreground">
        {label}
      </label>
      <select id={`flow-${key}`} className={selectClass} disabled={pending} value={settings[field] ? "1" : "0"} onChange={(e) => toggle(key, field, e.target.value === "1")}>
        <option value="1">{on}</option>
        <option value="0">{off}</option>
      </select>
    </div>
  )

  const help = (text: string, message: string | undefined) => (
    <div className="flex flex-col pt-2">
      <p className="text-sm text-muted-foreground">{text}</p>
      {message ? <MessagePreview label={explain.see} message={message} /> : null}
    </div>
  )

  return (
    <div className="flex flex-col">
      {error ? (
        <p role="alert" className="mb-2 text-base font-semibold text-destructive">
          {error}
        </p>
      ) : null}
      {onOff("Alertes météo", "weather", "weatherEnabled", "Activées", "Désactivées")}
      {help(explain.weather, previews?.weather)}
      {onOff("Relances d'entretien", "followups", "followupsEnabled", "Activées", "Désactivées")}
      {help(explain.followups(settings.followupsAutoSend), previews?.followup)}
      {onOff("Envoyer les relances sans me demander", "autoSend", "followupsAutoSend", "Oui", "Non")}
      {help(explain.autoSend, previews?.followup)}

      {services.length > 0 ? (
        <>
          <h2 className="mt-6 text-lg font-semibold text-foreground">Relancer après</h2>
          {services.map((s) => (
            <div key={s.id} className="border-b border-border">
              <div className="flex min-h-14 items-center justify-between gap-3 py-2">
                <label htmlFor={`flow-svc-${s.id}`} className="min-w-0 break-words text-base text-foreground">
                  {s.name}
                </label>
                <select
                  id={`flow-svc-${s.id}`}
                  className={selectClass}
                  disabled={pending}
                  value={months[s.id] == null ? "" : String(months[s.id])}
                  onChange={(e) => setDelay(s.id, e.target.value === "" ? null : Number(e.target.value))}
                >
                  <option value="">Jamais</option>
                  {choices.map((c) => (
                    <option key={c} value={c}>
                      {c} mois
                    </option>
                  ))}
                </select>
              </div>
              {settings.followupsAutoSend && proposed.includes(s.id) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                  <span className="text-sm text-muted-foreground">{explain.proposed}</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setDelay(s.id, months[s.id] ?? null)}
                    className="min-h-11 text-sm font-semibold text-primary disabled:opacity-50"
                  >
                    {explain.confirm}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
      <p className="mt-4 text-sm text-muted-foreground">Chaque choix est enregistré aussitôt. Un client ne reçoit jamais deux relances en moins de 30 jours.</p>
    </div>
  )
}
