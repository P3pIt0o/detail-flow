"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { X } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { answerTipAction } from "@/app/admin/(dashboard)/flow/tips-actions"
import { FlowBadge, flowCardClass } from "./flow-ui"

export type TipCardTexts = {
  cardTitle: string
  prefix: string
  useful: string
  notForMe: string
  close: string
  usefulDone: string
  notForMeDone: string
  manufacturer: string
  seeAll: string
}

/**
 * L155 — « Astuce de la semaine » sous les rendez-vous d'Aujourd'hui : une astuce du pack,
 * trois gestes (Utile, Pas pour moi, croix). Rien n'est envoyé.
 */
export function TipOfWeek({ title, text, texts, href }: { title: string; text: string; texts: TipCardTexts; href: string }) {
  const [done, setDone] = useState<null | "useful" | "not_for_me" | "closed">(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function answer(a: "useful" | "not_for_me" | "close") {
    setError(null)
    start(async () => {
      const r = await answerTipAction(a)
      if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
      setDone(a === "close" ? "closed" : a)
    })
  }

  if (done === "closed") return null
  if (done) {
    return (
      <section aria-label={texts.cardTitle} className={cn(flowCardClass, "flex flex-col gap-1")}>
        <p className="text-foreground">{done === "useful" ? texts.usefulDone : texts.notForMeDone}</p>
        <Link href={href} className="flex min-h-11 items-center text-sm font-semibold text-primary">
          {texts.seeAll}
        </Link>
      </section>
    )
  }

  return (
    <section aria-label={texts.cardTitle} className={cn(flowCardClass, "flex flex-col gap-2")}>
      <div className="flex items-start justify-between gap-2">
        <FlowBadge>{texts.cardTitle}</FlowBadge>
        <button type="button" aria-label={texts.close} disabled={pending} onClick={() => answer("close")} className="-mr-2 -mt-2 flex size-11 items-center justify-center text-muted-foreground">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p className="font-bold text-foreground">{title}</p>
      <p className="text-foreground">{text}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => answer("useful")} className={btnPrimary}>
          {texts.useful}
        </button>
        <button type="button" disabled={pending} onClick={() => answer("not_for_me")} className={btnOutline}>
          {texts.notForMe}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}
