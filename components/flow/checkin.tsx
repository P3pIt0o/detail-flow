"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import {
  answerFlowAllYesAction,
  answerFlowQuestionAction,
  requestFlowFollowUpAction,
  setFlowQuestionRetiredAction,
  type FlowActionResult,
} from "@/app/admin/(dashboard)/flow/actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import type { FlowQuestion } from "@/lib/flow/calls"
import type { CheckinItem } from "@/lib/flow/calls-store"
import { getFlowPack } from "@/lib/flow/pack"
import { DebriefCard, type DebriefTexts } from "./debrief-card"

/**
 * L129 — Point du soir : sous les questions, le débrief des visites qui n'en ont pas
 * encore (même carte que l'écran Fin de visite). Sans migration : `debriefIds` vide.
 */
export function FlowCheckin({
  items,
  photosHref,
  debriefIds = [],
  debriefTexts = null,
  tenant = null,
}: {
  items: CheckinItem[]
  photosHref: string
  debriefIds?: number[]
  debriefTexts?: DebriefTexts | null
  tenant?: string | null
}) {
  const missing = debriefTexts ? items.filter((i) => debriefIds.includes(i.id)) : []
  return (
    <>
      <CheckinQuestions items={items} photosHref={photosHref} />
      {debriefTexts && missing.length ? (
        <div className="flex flex-col gap-3">
          {missing.map((i) => (
            <DebriefCard key={i.id} bookingId={i.id} texts={debriefTexts} tenant={tenant} heading={[i.customerName, i.label].filter(Boolean).join(" · ")} />
          ))}
        </div>
      ) : null}
    </>
  )
}

/** Le point, une question par écran ; chaque touche enregistre et passe à la suivante. */
function CheckinQuestions({ items, photosHref }: { items: CheckinItem[]; photosHref: string }) {
  const t = getFlowPack().calls
  const [list] = useState(items)
  const [idx, setIdx] = useState(0)
  const [step, setStep] = useState(0)
  const [lines, setLines] = useState<string[]>([])
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [followUp, setFollowUp] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const item = list[idx]
  if (!item) {
    return <p className="rounded-2xl border border-border bg-card p-4 text-base text-muted-foreground">{t.checkin.empty}</p>
  }
  const questions = item.questions as FlowQuestion[]
  const q = questions[step]
  const remainingYesNo = questions.slice(step).filter((x) => x !== "feeling")

  const collect = (res: FlowActionResult, advanceTo: number) => {
    if (!res.ok) return setError(res.error ?? t.checkin.error)
    setError(null)
    setLines((l) => [...l, ...(res.messages ?? (res.message ? [res.message] : [])), ...(res.announce ? [res.announce] : [])])
    setNote("")
    setStep(advanceTo)
  }

  const answer = (answer: "yes" | "no" | "skip" | "note") =>
    start(async () => collect(await answerFlowQuestionAction({ bookingId: item.id, question: q, answer, note }), step + 1))

  const allYes = () =>
    start(async () => {
      if (q === "feeling") {
        const first = await answerFlowQuestionAction({ bookingId: item.id, question: q, answer: note.trim() ? "note" : "skip", note })
        if (!first.ok) return collect(first, step)
        setLines((l) => [...l, ...(first.message ? [first.message] : [])])
      }
      collect(await answerFlowAllYesAction(item.id), questions.length)
    })

  const retire = () =>
    start(async () => {
      const res = await setFlowQuestionRetiredAction(q, true)
      collect({ ...res, message: undefined }, step + 1)
    })

  const askFollowUp = () =>
    start(async () => {
      const res = await requestFlowFollowUpAction(item.id)
      setFollowUp((res.ok ? res.message : res.error) ?? null)
    })

  const next = () => {
    setIdx((i) => i + 1)
    setStep(0)
    setLines([])
    setFollowUp(null)
    setError(null)
  }

  return (
    <section aria-labelledby="flow-checkin-title" className="flex flex-col gap-3">
      <h2 id="flow-checkin-title" className="sr-only">
        {t.checkin.title}
      </h2>
      <p className="text-sm text-muted-foreground">{[item.customerName, item.label].filter(Boolean).join(" · ")}</p>
      <div className="rounded-2xl border border-primary/40 bg-card p-4 sm:p-5" aria-live="polite">
        {q ? (
          <>
            <h3 className="text-xl font-semibold text-foreground text-balance">{t.questions[q]}</h3>
            {q === "feeling" ? (
              <>
                <label className="sr-only" htmlFor="flow-note">
                  {t.buttons.notePlaceholder}
                </label>
                <textarea
                  id="flow-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder={t.buttons.notePlaceholder}
                  className="mt-3 w-full rounded-xl border border-border bg-background p-3 text-base"
                />
                <div className="mt-3 grid grid-cols-1 gap-2">
                  <button type="button" disabled={pending} onClick={() => answer(note.trim() ? "note" : "skip")} className={btnPrimary}>
                    {t.buttons.save}
                  </button>
                  <button type="button" disabled={pending} onClick={() => answer("skip")} className={btnOutline}>
                    {t.buttons.skip}
                  </button>
                  {remainingYesNo.length > 0 ? (
                    <button type="button" disabled={pending} onClick={allYes} className={btnOutline}>
                      {t.buttons.allYes}
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2">
                <button type="button" disabled={pending} onClick={() => answer("yes")} className={btnPrimary}>
                  {t.buttons.yes}
                </button>
                <button type="button" disabled={pending} onClick={() => answer("no")} className={btnOutline}>
                  {t.buttons.no}
                </button>
                <button type="button" disabled={pending} onClick={retire} className={btnOutline}>
                  {t.buttons.retire}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <h3 className="text-xl font-semibold text-foreground">{t.checkin.done}</h3>
            {lines.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-1 text-base text-foreground">
                {lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 grid grid-cols-1 gap-2">
              <Link href={photosHref} className={btnOutline}>
                {t.buttons.photos}
              </Link>
              {item.canFollowUp ? (
                followUp ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {followUp}
                  </p>
                ) : (
                  <button type="button" disabled={pending} onClick={askFollowUp} className={btnOutline}>
                    {t.buttons.followUp}
                  </button>
                )
              ) : null}
              {idx + 1 < list.length ? (
                <button type="button" onClick={next} className={btnPrimary}>
                  {list[idx + 1].customerName} →
                </button>
              ) : null}
            </div>
          </>
        )}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  )
}
