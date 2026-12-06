"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { getFlowPack } from "@/lib/flow/packs"
import type { FlowHomeItem, FlowJournalLine } from "@/lib/flow/home"
import { markFlowActionAction, snoozeFlowHomeAction } from "@/app/admin/(dashboard)/flow/actions"
import { answerFlowProposalAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { FlowActionButton } from "./flow-plan"

const btn = "min-h-11 flex-1 whitespace-nowrap sm:flex-none"
const btnLater =
  "inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"

/**
 * L132 / L136 — 3 actions du jour au maximum : une phrase, ce que vous y gagnez, un bouton
 * principal et « Me le reproposer demain » (enregistré 24 h).
 * Les boutons réutilisent les actions serveur (rôle et entreprise vérifiés côté serveur).
 */
export function FlowHomeActions({
  items,
  tenant,
  onAuthorize,
  canSnooze = true,
}: {
  items: FlowHomeItem[]
  tenant: string | null
  onAuthorize: () => void
  /** false (assistance) : seules les actions du plan peuvent être reportées. */
  canSnooze?: boolean
}) {
  const t = getFlowPack().home
  const router = useRouter()
  const [hidden, setHidden] = useState<string[]>([])
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const visible = items.filter((i) => !hidden.includes(i.key))
  const hide = (key: string) => setHidden((h) => [...h, key])

  function later(item: FlowHomeItem) {
    hide(item.key)
    start(async () => {
      const res =
        item.kind === "plan" ? await markFlowActionAction(item.action.key, "later") : await snoozeFlowHomeAction(item.key)
      if (!res.ok) {
        setHidden((h) => h.filter((k) => k !== item.key))
        setNotice({ ok: false, text: res.error })
      }
    })
  }

  function send(item: FlowHomeItem & { kind: "proposal" }) {
    start(async () => {
      const res = await answerFlowProposalAction(item.proposalId, true)
      setNotice({ ok: res.ok, text: res.message ?? (res.ok ? t.sent : t.gone) })
      hide(item.key)
      router.refresh()
    })
  }

  if (visible.length === 0 && !notice) return null
  return (
    <div className="flex flex-col">
      {notice ? (
        <p role="status" className={cn("py-2 text-base font-semibold", notice.ok ? "text-foreground" : "text-destructive")}>
          {notice.text}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y divide-border border-b border-border">
        {visible.map((item) => (
          <li key={item.key} className="flex flex-col gap-1 py-4">
            <p className="text-base font-semibold text-foreground text-balance">{item.title}</p>
            {item.detail ? <p className="text-sm text-muted-foreground">{item.detail}</p> : null}
            <p className="border-l-2 border-primary pl-2 text-sm text-foreground">{item.gain}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {item.kind === "plan" ? (
                <FlowActionButton
                  action={item.action}
                  tenant={tenant}
                  onAuthorize={onAuthorize}
                  className={btn}
                  authorizeLabel={t.authorize}
                />
              ) : item.kind === "proposal" ? (
                <button type="button" disabled={pending} onClick={() => send(item)} className={cn(btnPrimary, btn)}>
                  {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                  {item.cta}
                </button>
              ) : (
                <Link href={item.href.startsWith("/") ? withTenant(item.href, tenant) : item.href} className={cn(btnPrimary, btn)}>
                  {item.cta}
                </Link>
              )}
              {canSnooze || item.kind === "plan" ? (
                <button type="button" disabled={pending} onClick={() => later(item)} className={btnLater}>
                  {t.later}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** « Ce que j'ai fait pour vous » : une ligne par chose faite, avec l'heure. Vide → rien. */
export function FlowJournal({ lines }: { lines: FlowJournalLine[] }) {
  if (lines.length === 0) return null
  return (
    <section aria-labelledby="flow-journal" className="flex flex-col">
      <h2 id="flow-journal" className="text-base font-semibold text-foreground">
        {getFlowPack().home.journalTitle}
      </h2>
      <ul className="mt-1 flex flex-col">
        {lines.map((l) => (
          <li key={l.key} className="flex gap-3 py-1.5 text-sm text-muted-foreground">
            <span className="w-12 shrink-0 tabular-nums">{l.time}</span>
            <span className="min-w-0">{l.text}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
