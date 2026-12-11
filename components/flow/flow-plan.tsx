"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Check, Clock, MapPin } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowPlanAction } from "@/lib/flow/plan"
import type { FlowActionState } from "@/lib/flow/types"
import { markFlowActionAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowIconTile, FlowSheet, MessageBox, flowCardClass, flowMeta } from "./flow-ui"

/**
 * L125 — Bouton principal d'une action : ouvre un écran, ou une feuille avec
 * la recherche sur la carte et le message prêt (domaine autorisé), sinon
 * « Autoriser Flow ».
 */
export function FlowActionButton({
  action,
  tenant,
  onAuthorize,
  className,
  authorizeLabel = "Autoriser Flow à préparer le message",
  primary = true,
}: {
  action: FlowPlanAction
  tenant: string | null
  onAuthorize: () => void
  className?: string
  authorizeLabel?: string
  /** Un seul bouton bleu plein par écran : les autres cartes passent en contour. */
  primary?: boolean
}) {
  const main = primary ? btnPrimary : btnOutline
  const [open, setOpen] = useState(false)
  if (action.href) {
    return (
      <Link href={withTenant(action.href, tenant)} className={cn(main, className)}>
        {action.cta}
      </Link>
    )
  }
  if (!action.allowed) {
    return (
      <button type="button" onClick={onAuthorize} className={cn(btnOutline, className)}>
        {authorizeLabel}
      </button>
    )
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(main, className)}>
        {action.cta}
      </button>
      <FlowSheet open={open} onClose={() => setOpen(false)} label={action.title}>
        <div className="flex flex-col gap-3 pr-8">
          <p className="text-lg font-semibold text-foreground text-balance">{action.title}</p>
          <p className="text-sm text-muted-foreground">{action.why}</p>
        </div>
        <div className="mt-3 flex flex-col gap-3">
          {action.mapsUrl ? (
            <a href={action.mapsUrl} target="_blank" rel="noopener noreferrer" className={btnOutline}>
              <MapPin className="size-5" aria-hidden="true" />
              Voir sur la carte
            </a>
          ) : null}
          {action.message ? <MessageBox message={action.message} /> : null}
        </div>
      </FlowSheet>
    </>
  )
}

const LATER_LABEL = getFlowPack().home.later

function ActionCard({
  action,
  tenant,
  onAuthorize,
  onAnswered,
  primary,
}: {
  action: FlowPlanAction
  tenant: string | null
  onAuthorize: () => void
  primary: boolean
  onAnswered: (key: string) => void
}) {
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  function answer(state: FlowActionState) {
    setError(null)
    setLeaving(true)
    startTransition(async () => {
      const res = await markFlowActionAction(action.key, state)
      if (res.ok) onAnswered(action.key)
      else {
        setLeaving(false)
        setError(res.error)
      }
    })
  }

  if (action.key === "pricing_check") {
    return (
      <li className={cn(flowCardClass, "flex items-center gap-3", leaving && "flow-out")}>
        <FlowIconTile actionKey={action.key} />
        <p className="min-w-0 flex-1 text-base font-semibold text-foreground text-balance">{action.title}</p>
        <FlowActionButton action={action} tenant={tenant} onAuthorize={onAuthorize} primary={false} className="shrink-0" />
      </li>
    )
  }

  return (
    <li
      className={cn(flowCardClass, "flex flex-col gap-2", leaving && "flow-out")}
    >
      <div className="flex items-start gap-3">
        <FlowIconTile actionKey={action.key} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{flowMeta(action.key).category}</p>
          <p className="text-base font-semibold text-foreground text-balance">{action.title}</p>
        </div>
        <button
          type="button"
          disabled={leaving}
          onClick={() => answer("later")}
          aria-label={LATER_LABEL}
          title={LATER_LABEL}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          <Clock className="size-5" aria-hidden="true" />
        </button>
      </div>
      <p className="text-sm text-muted-foreground">{action.why}</p>
      <FlowActionButton action={action} tenant={tenant} onAuthorize={onAuthorize} primary={primary} className="mt-1 w-full" />
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Votre réponse">
        {(
          [
            { state: "done", label: "Faite" },
            { state: "dismissed", label: "Pas pour moi" },
          ] as { state: FlowActionState; label: string }[]
        ).map(({ state, label }) => (
          <button
            key={state}
            type="button"
            disabled={leaving}
            onClick={() => answer(state)}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl px-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            {state === "done" ? <Check className="size-4" aria-hidden="true" /> : null}
            {label}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  )
}

export function FlowPlan({
  actions,
  tenant,
  onAuthorize,
}: {
  actions: FlowPlanAction[]
  tenant: string | null
  onAuthorize: () => void
}) {
  const router = useRouter()
  const [hidden, setHidden] = useState<string[]>([])
  const visible = actions.filter((a) => !hidden.includes(a.key))

  if (visible.length === 0) {
    return (
      <p className="flow-in rounded-2xl border border-border bg-card p-4 text-base text-foreground">
        Vous êtes à jour. Les actions mises de côté reviendront plus tard.
      </p>
    )
  }
  return (
    <ul className="flex flex-col gap-3">
      {visible.map((a, i) => (
        <ActionCard
          key={a.key}
          primary={i === 0}
          action={a}
          tenant={tenant}
          onAuthorize={onAuthorize}
          onAnswered={(key) => {
            setHidden((h) => [...h, key])
            router.refresh()
          }}
        />
      ))}
    </ul>
  )
}
