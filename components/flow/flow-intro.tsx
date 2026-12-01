"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { Building2, BellRing, Camera } from "lucide-react"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import { markFlowIntroSeenAction } from "@/app/admin/(dashboard)/flow/actions"

/** Une illustration au trait par écran, dans l'ordre des écrans du pack. */
const ICONS = [Building2, BellRing, Camera]
/** Écran des publications (3e) : porte la mention « bientôt » tant qu'elles ne sont pas activées. */
const SOCIAL_SLIDE = 2

/**
 * L136 — Présentation en 3 écrans plein écran, affichée une seule fois par entreprise.
 * « Vu » est enregistré en base ; si l'écriture échoue, repli sur cet appareil.
 */
export function FlowIntro({
  storageKey,
  onTry,
  instagramNote = null,
}: {
  storageKey: string
  onTry: () => void
  instagramNote?: string | null
}) {
  const t = getFlowPack().presentation
  const [step, setStep] = useState(0)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === "1") setClosed(true)
    } catch {
      // stockage indisponible : la base reste la référence
    }
  }, [storageKey])

  if (closed) return null

  const keepLocally = () => {
    try {
      localStorage.setItem(storageKey, "1")
    } catch {
      // rien à faire
    }
  }

  function finish() {
    setClosed(true)
    markFlowIntroSeenAction().then((res) => {
      if (!res.ok) keepLocally()
    }, keepLocally)
  }

  const slide = t.slides[step]
  const Icon = ICONS[step % ICONS.length]
  const last = step === t.slides.length - 1

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="flow-intro-title"
      onKeyDown={(e) => e.key === "Escape" && finish()}
      className="fixed inset-0 z-[60] overflow-y-auto bg-background"
    >
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-4 px-4 py-6">
        <div className="flex gap-1.5" aria-label={`Écran ${step + 1} sur ${t.slides.length}`}>
          {t.slides.map((s, i) => (
            <span key={s.title} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
          ))}
        </div>
        <div key={step} className="flow-in flex flex-1 flex-col items-center justify-center gap-4 text-center" aria-live="polite">
          <Icon className="size-24 text-primary" strokeWidth={1.25} aria-hidden="true" />
          <h2 id="flow-intro-title" className="text-2xl font-bold text-foreground text-balance">
            {slide.title}
          </h2>
          <p className="text-base text-muted-foreground text-balance">{slide.text}</p>
          {instagramNote && step === SOCIAL_SLIDE ? <p className="text-sm font-semibold text-foreground">{instagramNote}</p> : null}
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (!last) return setStep(step + 1)
            finish()
            onTry()
          }}
          className={cn(btnPrimary, "min-h-12 w-full")}
        >
          {last ? t.start : t.next}
        </button>
        <button type="button" onClick={finish} className="min-h-11 text-sm font-semibold text-primary">
          {t.skip}
        </button>
      </div>
    </div>
  )
}

/** L136 — Formule sans Flow : les 3 bénéfices, puis la page d'abonnement. Aucun prix. */
export function FlowOffer({ plansHref, instagramNote = null }: { plansHref: string | null; instagramNote?: string | null }) {
  const t = getFlowPack().presentation
  return (
    <section aria-label="Flow" className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {t.slides.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-1 py-4">
            <p className="text-base font-semibold text-foreground text-balance">{s.title}</p>
            <p className="text-sm text-muted-foreground">{s.text}</p>
            {instagramNote && i === SOCIAL_SLIDE ? <p className="text-sm font-semibold text-foreground">{instagramNote}</p> : null}
          </li>
        ))}
      </ul>
      {plansHref ? (
        <Link href={plansHref} className={cn(btnPrimary, "min-h-12 w-full")}>
          {t.plans}
        </Link>
      ) : null}
    </section>
  )
}
