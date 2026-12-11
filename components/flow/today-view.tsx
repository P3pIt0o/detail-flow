"use client"

import Link from "next/link"
import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { withTenant } from "@/lib/tenant-link"
import { markFlowShownAction } from "@/app/admin/(dashboard)/flow/actions"
import type { DoneLine } from "@/lib/flow/done-journal"
import type { FlowHomeItem } from "@/lib/flow/home"
import { FlowHomeActions } from "./flow-home"

export const PHOTO_IDEA = {
  title: "Ajoutez des photos avant et après à votre page",
  cta: "Ajouter des photos",
  href: "/admin/parametres?tab=gallery",
}

/** L156 — « Ce que Flow a fait » : une ligne par action, complétée par son résultat. */
export function DoneJournal({ lines }: { lines: DoneLine[] }) {
  if (lines.length === 0) return null
  return (
    <section aria-labelledby="flow-done" className="flex flex-col">
      <h2 id="flow-done" className="text-lg font-semibold text-foreground">
        Ce que Flow a fait
      </h2>
      <ul className="mt-1 flex flex-col">
        {lines.map((l) => (
          <li key={l.key} className="border-b border-border py-2.5 text-sm text-foreground">
            {l.text}
            <span className="block text-sm text-muted-foreground tabular-nums">
              {l.time}
              {l.result ? <span className="font-semibold text-primary"> · {l.result}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** État vide : « Tout est à jour » et UNE seule idée utile (jamais de phrase contradictoire). */
export function UpToDate({
  idea,
  tenant,
  canSnooze,
  mark,
}: {
  idea: FlowHomeItem | null
  tenant: string | null
  canSnooze: boolean
  /** L151 — type d'idée montré, à mémoriser (null : assistance). */
  mark: { type: string; event: string } | null
}) {
  const router = useRouter()
  const markType = mark?.type
  const markEvent = mark?.event
  useEffect(() => {
    if (markType !== undefined && markEvent !== undefined) void markFlowShownAction(markType, markEvent).catch(() => undefined)
  }, [markType, markEvent])
  return (
    <section aria-labelledby="flow-up-to-date" className="flex flex-col gap-2">
      <h2 id="flow-up-to-date" className="text-lg font-semibold text-foreground">
        Tout est à jour
      </h2>
      {idea ? (
        <FlowHomeActions items={[idea]} tenant={tenant} canSnooze={canSnooze} onAuthorize={() => router.push(withTenant("/admin/flow/reglages#autres", tenant))} />
      ) : (
        <>
          <p className="text-base text-muted-foreground">{PHOTO_IDEA.title}</p>
          <Link href={withTenant(PHOTO_IDEA.href, tenant)} className={btnPrimary}>
            {PHOTO_IDEA.cta}
          </Link>
        </>
      )}
    </section>
  )
}

/** Point du jour et bilans, repliés en bas (« ?bilan=prix » les ouvre). */
export function MoreBlock({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="border-t border-border">
      <summary className="flex min-h-14 cursor-pointer items-center text-base font-semibold text-foreground">Point du jour et bilans</summary>
      <div className="flex flex-col gap-6 pb-4">{children}</div>
    </details>
  )
}
