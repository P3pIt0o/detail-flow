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
  /** L156 — ce que fait le message habituel de Flow tant que ce texte n'est pas activé. */
  flowMessage?: "auto" | "ask" | "off"
}

const FLOW_MESSAGE = {
  auto: "Pour le moment, le message habituel de Flow part.",
  ask: "Pour le moment, le message habituel de Flow attend votre validation.",
  off: "Pour le moment, rien ne part.",
}

const selectClass = "min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-base text-foreground disabled:opacity-50"
const cardClass = "flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"

/** L91 — quatre automatisations : interrupteur, délai, texte modifiable prérempli. */
export function AutomationsScreen({
  rules,
  choices,
  services,
  smsLeft,
  editorOnly = false,
  ownText,
}: {
  /** L156 — dans une ligne des réglages : délai et texte seulement (« Tout seul / Me demande » est au-dessus). */
  editorOnly?: boolean
  /** L156 — entretien et clients absents : votre texte remplace celui de Flow, au choix, quand la ligne envoie seule. */
  ownText?: "available" | "only_auto"
  smsLeft: number | null
  rules: AutomationView[]
  choices: number[]
  services: Array<{ id: number; name: string; months: number | null }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editDelays, setEditDelays] = useState(false)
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
      {rules.map((r) => {
        const label = AUTOMATION_LABELS[r.type]
        const draft = drafts[r.type] ?? r.body
        const save = (patch: { enabled?: boolean; delay?: number | null; body?: string }) =>
          run(() => saveAutomationRuleAction({ type: r.type, enabled: patch.enabled ?? r.enabled, delay: patch.delay !== undefined ? patch.delay : r.delay, body: patch.body ?? (draft !== r.body ? draft : r.customized ? r.body : null) }))
        return (
          <section key={r.type} className={cardClass} aria-label={label.title}>
            {editorOnly ? (
              <h3 className="text-base font-semibold text-foreground">{label.title}</h3>
            ) : (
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
            )}
            {ownText === "available" ? (
              <label className="flex min-h-11 items-center justify-between gap-3 text-base text-foreground">
                Envoyer ce texte
                <input
                  type="checkbox"
                  role="switch"
                  className="size-6 shrink-0"
                  checked={r.enabled}
                  disabled={pending}
                  onChange={(e) => save({ enabled: e.target.checked })}
                  aria-label={`Envoyer ce texte : ${label.title}`}
                />
              </label>
            ) : null}
            {ownText ? (
              <p className="text-sm text-muted-foreground">
                {ownText === "only_auto"
                  ? "Ce texte et ce délai servent seulement en « Tout seul »."
                  : r.enabled
                    ? "Ce texte part à la place du message habituel de Flow."
                    : FLOW_MESSAGE[r.flowMessage ?? "auto"]}
              </p>
            ) : null}
            {(editorOnly || r.enabled) && r.delayChoices.length > 0 && label.delayUnit ? (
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
            {!editorOnly && r.enabled && r.type === "maintenance" ? (
              <div className="flex flex-col gap-2 text-base text-foreground">
                <span>
                  Délai par prestation :{" "}
                  {services.filter((s) => s.months).map((s) => `${s.name} ${s.months} mois`).join(" · ") || "aucun"}{" "}
                  <button type="button" className="underline" onClick={() => setEditDelays((v) => !v)}>
                    Modifier
                  </button>
                </span>
                {editDelays ? (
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
              </div>
            ) : null}
            {editorOnly || r.enabled ? (
            <>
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
            </>
            ) : null}
          </section>
        )
      })}
      <p className={cn("text-muted-foreground", editorOnly ? "text-sm" : "rounded-2xl border border-border bg-card p-4 text-base")}>
        Envois : SMS{smsLeft !== null ? ` (SMS offerts restants : ${smsLeft})` : ""}, sinon e-mail.
      </p>
    </div>
  )
}
