"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { createProspectAction, deleteProspectAction, saveProspectAction } from "@/app/admin/(dashboard)/clients/prospects/actions"
import { FOLLOWUP_MAX_DAYS, FOLLOWUP_MIN_DAYS, PROSPECT_STAGES, STAGE_LABELS, type ProspectStage } from "@/lib/prospection/stages"
import { PROSPECT_TARGETS, TARGETS, type ProspectTarget } from "@/lib/prospection/targets"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"

export type ProspectFormValues = {
  name: string
  target: ProspectTarget | ""
  contactName: string
  phone: string
  email: string
  address: string
  stage: ProspectStage
  note: string
  nextAction: string
  nextActionDate: string
  followupEnabled: boolean
  followupDelayDays: number
  followupMessage: string
}

const field = "mt-1 block w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground focus:border-primary focus:outline-none"
const label = "block text-sm font-medium text-foreground"

/** L121 — fiche prospect (création ou modification). Le serveur revalide tout. */
export function ProspectForm({
  id,
  initial,
  listHref,
  detailHrefBase,
  followupInfo,
}: {
  /** Absent = création. */
  id?: number
  initial: ProspectFormValues
  listHref: string
  /** Préfixe de l'URL d'une fiche (création : redirection vers la fiche créée). */
  detailHrefBase: string
  followupInfo?: { label: string; tone: "muted" | "info" | "ok" | "warn" } | null
}) {
  const router = useRouter()
  const [v, setV] = useState<ProspectFormValues>(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof ProspectFormValues>(k: K, value: ProspectFormValues[K]) => setV((s) => ({ ...s, [k]: value }))

  const payload = () => ({ ...v, target: v.target || null })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = id ? await saveProspectAction(id, payload()) : await createProspectAction(payload())
      if (!r.ok) return setMsg({ ok: false, text: r.message ?? "Enregistrement impossible." })
      if (!id && r.id) {
        const [path, query] = detailHrefBase.split("?")
        router.push(`${path}/${r.id}${query ? `?${query}` : ""}`)
        return
      }
      setMsg({ ok: true, text: r.message ?? "Enregistré" })
      router.refresh()
    })
  }

  function remove() {
    if (!id || !window.confirm("Supprimer ce prospect de votre liste ?")) return
    start(async () => {
      const r = await deleteProspectAction(id)
      if (!r.ok) return setMsg({ ok: false, text: r.message ?? "Suppression impossible." })
      router.push(listHref)
    })
  }

  const chip = (on: boolean) =>
    cn(
      "inline-flex min-h-10 items-center rounded-full border px-3 text-sm",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-primary",
    )

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset>
        <legend className={label}>Étape</legend>
        <div className="mt-1 flex flex-wrap gap-1">
          {PROSPECT_STAGES.map((s) => (
            <button key={s} type="button" className={chip(v.stage === s)} aria-pressed={v.stage === s} onClick={() => set("stage", s)}>
              {STAGE_LABELS[s]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <label className={label}>
            Nom de l&apos;entreprise
            <input className={field} value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={160} required />
          </label>
          <label className={label}>
            Type de pro
            <select className={field} value={v.target} onChange={(e) => set("target", e.target.value as ProspectTarget | "")}>
              <option value="">Non précisé</option>
              {PROSPECT_TARGETS.map((t) => (
                <option key={t} value={t}>
                  {TARGETS[t].label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Adresse
            <input className={field} value={v.address} onChange={(e) => set("address", e.target.value)} maxLength={240} />
          </label>
          <label className={label}>
            Personne à voir
            <input className={field} value={v.contactName} onChange={(e) => set("contactName", e.target.value)} maxLength={120} />
          </label>
          <label className={label}>
            Téléphone
            <input className={field} type="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} maxLength={40} />
          </label>
          <label className={label}>
            E-mail (saisi par vous)
            <input className={field} type="email" value={v.email} onChange={(e) => set("email", e.target.value)} maxLength={254} />
          </label>
        </div>

        <div className="space-y-3">
          <label className={label}>
            Note
            <textarea className={cn(field, "min-h-20")} value={v.note} onChange={(e) => set("note", e.target.value)} maxLength={2000} />
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className={label}>
              Prochaine action
              <input className={field} value={v.nextAction} onChange={(e) => set("nextAction", e.target.value)} maxLength={160} placeholder="Repasser, appeler…" />
            </label>
            <label className={label}>
              Date
              <input className={field} type="date" value={v.nextActionDate} onChange={(e) => set("nextActionDate", e.target.value)} />
            </label>
          </div>

          {id ? (
            <div className="rounded-xl border border-border bg-card p-3">
              <label className="flex min-h-11 items-start gap-2 text-sm font-semibold text-foreground">
                <input type="checkbox" className="mt-1 size-5" checked={v.followupEnabled} onChange={(e) => set("followupEnabled", e.target.checked)} />
                Relancer par e-mail si le devis reste sans réponse
              </label>
              {v.followupEnabled ? (
                <div className="mt-2 space-y-2">
                  <label className={label}>
                    Après (jours)
                    <input
                      className={field}
                      type="number"
                      inputMode="numeric"
                      min={FOLLOWUP_MIN_DAYS}
                      max={FOLLOWUP_MAX_DAYS}
                      value={v.followupDelayDays}
                      onChange={(e) => set("followupDelayDays", Number(e.target.value))}
                    />
                  </label>
                  <label className={label}>
                    Texte de la relance
                    <textarea className={cn(field, "min-h-40")} value={v.followupMessage} onChange={(e) => set("followupMessage", e.target.value)} maxLength={3000} />
                  </label>
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted-foreground">
                Un seul e-mail par devis, envoyé seulement si l&apos;étape est toujours « Devis envoyé ». Il porte le nom de votre entreprise, votre
                adresse de réponse et un lien pour ne plus en recevoir.
              </p>
              {followupInfo ? (
                <p className={cn("mt-2 text-sm", followupInfo.tone === "warn" ? "text-destructive" : followupInfo.tone === "ok" ? "text-primary" : "text-muted-foreground")}>
                  {followupInfo.label}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {msg ? (
        <p role="status" className={cn("text-sm", msg.ok ? "text-primary" : "text-destructive")}>
          {msg.text}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? "Enregistrement…" : id ? "Enregistrer" : "Ajouter à ma liste"}
        </button>
        {id ? (
          <button type="button" className={btnOutline} onClick={remove} disabled={pending}>
            <Trash2 className="size-4" aria-hidden="true" />
            Supprimer
          </button>
        ) : null}
      </div>
    </form>
  )
}
