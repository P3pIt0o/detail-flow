"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import {
  resetAutomationBodyAction,
  saveAutomationRuleAction,
  saveMaintenanceDelayAction,
} from "@/app/admin/(dashboard)/flow/relances/actions"
import { AUTOMATION_LABELS, MAX_BODY_LENGTH, type AutomationType } from "@/lib/automations/rules"

export type AutomationView = {
  type: AutomationType
  enabled: boolean
  delay: number | null
  delayChoices: number[]
  body: string
  customized: boolean
}

const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"
const cardClass = "flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"

/** L91 — quatre automatisations : interrupteur, délai, texte modifiable prérempli. */
export function AutomationsScreen({
  rules,
  choices,
  services,
  smsLeft,
}: {
  smsLeft: number | null
  rules: AutomationView[]
  choices: number[]
  services: Array<{ id: number; name: string; months: number | null }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(rules.map((r) => [r.type, r.body])))

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (!r.ok) setError(r.error ?? "Enregistrement impossible.")
      router.refresh()
    })

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700">
          {error}
        </p>
      ) : null}
      <p className="text-base text-foreground">
        Envois : par SMS{smsLeft !== null ? ` (SMS offerts restants : ${smsLeft})` : ""}, sinon par e-mail. Un SMS long compte pour plusieurs SMS. Le remerciement s&apos;ajoute à votre demande d&apos;avis.
      </p>
      {rules.map((r) => {
        const label = AUTOMATION_LABELS[r.type]
        const draft = drafts[r.type] ?? r.body
        const save = (patch: { enabled?: boolean; delay?: number | null; body?: string }) =>
          run(() => saveAutomationRuleAction({ type: r.type, enabled: patch.enabled ?? r.enabled, delay: patch.delay !== undefined ? patch.delay : r.delay, body: patch.body ?? (draft !== r.body ? draft : r.customized ? r.body : null) }))
        return (
          <section key={r.type} className={cardClass} aria-label={label.title}>
            <label className="flex min-h-11 items-center justify-between gap-3">
              <span className="flex flex-col">
                <span className="text-lg font-semibold text-foreground">{label.title}</span>
                <span className="text-base text-muted-foreground">{label.sentence}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="size-6 shrink-0"
                checked={r.enabled}
                disabled={pending}
                onChange={(e) => save({ enabled: e.target.checked })}
                aria-label={`Activer : ${label.title}`}
              />
            </label>
            {r.delayChoices.length > 0 && label.delayUnit ? (
              <label className="flex items-center justify-between gap-3 text-base text-foreground">
                {r.type === "quote" ? "Relancer après" : "Relancer après une absence de"}
                <select
                  className={selectClass}
                  value={r.delay ?? ""}
                  disabled={pending}
                  onChange={(e) => save({ delay: Number(e.target.value) })}
                >
                  {r.delayChoices.map((d) => (
                    <option key={d} value={d}>
                      {d} {label.delayUnit}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {r.type === "maintenance" ? (
              <ul className="flex flex-col gap-2">
                {services.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 text-base text-foreground">
                    <span>{s.name}</span>
                    <select
                      className={selectClass}
                      value={s.months ?? ""}
                      disabled={pending}
                      onChange={(e) => run(() => saveMaintenanceDelayAction(s.id, e.target.value === "" ? null : Number(e.target.value)))}
                      aria-label={`Délai d'entretien : ${s.name}`}
                    >
                      <option value="">Jamais</option>
                      {choices.map((m) => (
                        <option key={m} value={m}>
                          {m} mois
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            ) : null}
            <label className="flex flex-col gap-1 text-base text-foreground">
              Texte du message
              <textarea
                className={cn("min-h-28 rounded-xl border border-border bg-card p-3 text-base")}
                value={draft}
                maxLength={MAX_BODY_LENGTH}
                disabled={pending}
                onChange={(e) => setDrafts((d) => ({ ...d, [r.type]: e.target.value }))}
              />
              <span className="text-sm text-muted-foreground">
                Variables : {"{prenom}"}, {"{entreprise}"}, {"{prestation}"}, {"{lien}"}. Le lien pour ne plus recevoir de messages est toujours ajouté.
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnOutline} disabled={pending || draft === r.body} onClick={() => save({ body: draft })}>
                Enregistrer le texte
              </button>
              <button type="button" className={btnOutline} disabled={pending || !r.customized} onClick={() => run(() => resetAutomationBodyAction(r.type))}>
                Rétablir le texte d&apos;origine
              </button>
            </div>
          </section>
        )
      })}
    </div>
  )
}
