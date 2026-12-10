"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { removeRuleAction, restoreTopicAction, saveNotesAction } from "@/app/admin/(dashboard)/flow/point-actions"

const card = "flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
const line = "flex min-h-[52px] items-center justify-between gap-3 border-b border-border py-2 last:border-b-0"

/** L129 — « Ce que Flow sait de moi » : lire et corriger (règles, refus, notes). */
export function MemoryView({
  profile,
  rules,
  never,
  worked,
  notes,
}: {
  profile: string
  rules: Array<{ id: string; text: string }>
  never: Array<{ key: string; label: string }>
  worked: string[]
  notes: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(notes)
  const [ask, confirmDialog] = useConfirm()

  async function removeRule(rule: { id: string; text: string }) {
    if (!(await ask({ title: "Retirer cette règle ?", description: rule.text, confirmLabel: "Retirer" }))) return
    run(() => removeRuleAction(rule.id))
  }

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => {
    setError(null)
    start(async () => {
      const res = await fn()
      if (!res.ok) return setError(res.error ?? "Enregistrement impossible.")
      after?.()
      router.refresh()
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Ce que Flow sait de moi</h1>
        <p className="mt-1 text-sm text-muted-foreground">Lisez et corrigez. Flow le relit avant chaque proposition.</p>
      </header>
      <section className={card}>
        <h2 className="font-bold text-foreground">Profil</h2>
        <p className="text-muted-foreground">{profile || "Répondez au questionnaire de Flow pour compléter votre profil."}</p>
      </section>
      <section className={card}>
        <h2 className="font-bold text-foreground">Règles</h2>
        {rules.length === 0 ? <p className="text-muted-foreground">Aucune règle. Écrivez-en une dans le point du jour.</p> : null}
        {rules.map((r) => (
          <div key={r.id} className={line}>
            <span className="text-foreground">{r.text}</span>
            <button type="button" disabled={pending} onClick={() => void removeRule(r)} className="min-h-11 font-semibold text-primary">
              Retirer
            </button>
          </div>
        ))}
      </section>
      <section className={card}>
        <h2 className="font-bold text-foreground">Refusé « Jamais »</h2>
        {never.length === 0 ? <p className="text-muted-foreground">Rien pour l&apos;instant.</p> : null}
        {never.map((n) => (
          <div key={n.key} className={line}>
            <span className="text-foreground">{n.label}</span>
            <button type="button" disabled={pending} onClick={() => run(() => restoreTopicAction(n.key))} className="min-h-11 font-semibold text-primary">
              Réautoriser
            </button>
          </div>
        ))}
      </section>
      <section className={card}>
        <h2 className="font-bold text-foreground">Ce qui a marché</h2>
        {worked.length === 0 ? <p className="text-muted-foreground">Flow le notera au fil des jours.</p> : null}
        {worked.map((w, i) => (
          <p key={i} className="text-muted-foreground">
            {w}
          </p>
        ))}
      </section>
      <section className={card}>
        <h2 className="font-bold text-foreground">Notes</h2>
        {editing ? (
          <>
            <textarea
              value={text}
              maxLength={2000}
              rows={5}
              onChange={(e) => setText(e.target.value)}
              aria-label="Notes"
              className="w-full rounded-xl border border-border bg-background p-3 text-base"
            />
            <button type="button" disabled={pending} onClick={() => run(() => saveNotesAction(text), () => setEditing(false))} className={btnPrimary}>
              Enregistrer
            </button>
          </>
        ) : (
          <>
            <p className="whitespace-pre-line text-muted-foreground">{notes || "Aucune note."}</p>
            <button type="button" onClick={() => setEditing(true)} className={btnOutline}>
              Corriger le texte
            </button>
          </>
        )}
      </section>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {confirmDialog}
    </div>
  )
}
