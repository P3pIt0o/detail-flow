"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ChevronRight, MapPin } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import type { DailyPoint, DailyProposal } from "@/lib/flow/daily/types"
import type { TopicAnswer } from "@/lib/flow/memory/model"
import {
  answerProposalAction,
  gapDeclineAction,
  gapSendAction,
  gapSettingsAction,
  sendFreeTextAction,
  updateDailySettingsAction,
} from "@/app/admin/(dashboard)/flow/point-actions"
import type { GapView } from "@/lib/flow/gaps/run"
import { FlowBadge, MessageBox, flowCardClass } from "./flow-ui"

export type DailyTextsProps = {
  openQuestion: string
  quietLine: string
  calibrationIntro: string
}

/** Une proposition : « Oui » / « Pas maintenant » / « Jamais ». Retour immédiat, la suivante apparaît. */
function ProposalCard({
  p,
  tenant,
  onAnswered,
  plain = false,
}: {
  p: DailyProposal
  tenant: string | null
  onAnswered: (id: string) => void
  plain?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ message: string | null; mapsUrl: string | null; info: string | null } | null>(null)

  function answer(a: TopicAnswer) {
    setError(null)
    start(async () => {
      const res = await answerProposalAction(p.id, a)
      if (!res.ok) return setError(res.error)
      if (a !== "yes") return onAnswered(p.id)
      if (res.href && !res.message && !res.mapsUrl && !res.info) {
        router.push(withTenant(res.href, tenant))
        return
      }
      setResult({ message: res.message, mapsUrl: res.mapsUrl, info: res.info })
    })
  }

  return (
    <div className={cn(!plain && flowCardClass, "flex flex-col gap-2")}>
      <p className="font-bold text-foreground">{p.title}</p>
      <p className="text-muted-foreground">{p.detail}</p>
      {result ? (
        <div className="flex flex-col gap-2">
          {result.info ? <p className="text-base text-foreground">{result.info}</p> : null}
          {result.mapsUrl ? (
            <a href={result.mapsUrl} target="_blank" rel="noopener noreferrer" className={btnOutline}>
              <MapPin className="size-5" aria-hidden="true" />
              Voir la carte
            </a>
          ) : null}
          {result.message ? <MessageBox message={result.message} /> : null}
          {p.href ? (
            <Link href={withTenant(p.href, tenant)} className={btnOutline}>
              {p.cta}
            </Link>
          ) : null}
          <button type="button" onClick={() => onAnswered(p.id)} className="min-h-11 text-sm font-semibold text-primary">
            Suivante
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.2fr_1fr_1fr]">
          <button type="button" disabled={pending} onClick={() => answer("yes")} className={cn(btnPrimary, "col-span-2 sm:col-span-1")}>
            Oui
          </button>
          <button type="button" disabled={pending} onClick={() => answer("later")} className={btnOutline}>
            Pas maintenant
          </button>
          <button type="button" disabled={pending} onClick={() => answer("never")} className={btnOutline}>
            Jamais
          </button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Saisie libre : consignes et demandes (« pas de SMS le dimanche »). */
function FreeText({ question }: { question: string }) {
  const router = useRouter()
  const [text, setText] = useState("")
  const [reply, setReply] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  function send() {
    setError(null)
    start(async () => {
      const res = await sendFreeTextAction(text)
      if (!res.ok) return setError(res.error)
      setReply(res.reply)
      setText("")
      router.refresh()
    })
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <label htmlFor="flow-free" className="font-bold text-foreground">
        {question}
      </label>
      <textarea
        id="flow-free"
        value={text}
        maxLength={500}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        placeholder="Ex. : pas de SMS le dimanche"
        className="w-full rounded-xl border border-border bg-background p-3 text-base"
      />
      <button type="button" onClick={send} disabled={pending || text.trim().length < 3} className={btnPrimary}>
        Envoyer à Flow
      </button>
      {reply ? (
        <p aria-live="polite" className="text-sm text-foreground">
          {reply}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * L129 — Le point du jour. `compact` (Aujourd'hui) : la première proposition et
 * un lien vers la page Flow ; sinon tout : propositions, « Fait pour vous »,
 * question du jour, question de calibrage et saisie libre.
 */
export function DailyBrief({
  point,
  nextAt,
  texts,
  tenant,
  compact = false,
}: {
  point: DailyPoint | null
  /** Heure du prochain point quand celui du jour n'est pas encore prêt. */
  nextAt: string | null
  texts: DailyTextsProps
  tenant: string | null
  compact?: boolean
}) {
  const [answered, setAnswered] = useState<string[]>([])
  const open = (point?.proposals ?? []).filter((p) => !p.answer && !answered.includes(p.id))
  const onAnswered = (id: string) => setAnswered((a) => [...a, id])
  const flowHref = withTenant("/admin/flow", tenant)

  if (compact) {
    const first = open[0]
    return (
      <section aria-label="Point du jour" className={cn(flowCardClass, "flex flex-col gap-2")}>
        <FlowBadge>Flow · point du jour</FlowBadge>
        {!point ? (
          <p className="text-muted-foreground">Votre point du jour arrive à {nextAt ?? "08:00"}.</p>
        ) : first ? (
          <>
            <ProposalCard key={first.id} p={first} tenant={tenant} onAnswered={onAnswered} plain />
            {open.length > 1 ? (
              <Link href={flowHref} className="flex min-h-11 items-center justify-center gap-1 font-semibold text-primary">
                {open.length - 1} {open.length - 1 > 1 ? "autres propositions" : "autre proposition"}
                <ChevronRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
          </>
        ) : (
          <Link href={flowHref} className="flex min-h-11 items-center gap-1 font-semibold text-primary">
            {point.done[0]?.text ?? point.calibration ?? texts.quietLine}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </section>
    )
  }

  return (
    <section aria-labelledby="flow-daily" className="flex flex-col gap-3">
      <h2 id="flow-daily" className="text-2xl font-bold tracking-tight text-foreground">
        Le point du jour
      </h2>
      {point?.calibrationDay ? (
        <p className="text-sm text-muted-foreground">Semaine d&apos;apprentissage · jour {point.calibrationDay} sur 7</p>
      ) : null}
      {!point ? <p className="text-muted-foreground">Votre point du jour arrive à {nextAt ?? "08:00"}.</p> : null}
      {point && point.quiet && open.length === 0 ? <p className="text-muted-foreground">{texts.quietLine}</p> : null}
      {open.map((p) => (
        <ProposalCard key={p.id} p={p} tenant={tenant} onAnswered={onAnswered} />
      ))}
      {point?.done.length ? (
        <div className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4">
          <p className="font-bold text-foreground">Fait pour vous</p>
          {point.done.map((d) => (
            <p key={d.topic} className="text-muted-foreground">
              {d.text}
            </p>
          ))}
        </div>
      ) : null}
      {point?.question ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <p className="font-bold text-foreground">Le saviez-vous ?</p>
          <p className="font-semibold text-foreground">{point.question.question}</p>
          <p className="text-muted-foreground">{point.question.answer}</p>
          {point.question.href ? (
            <Link href={withTenant(point.question.href, tenant)} className={btnOutline}>
              Voir
            </Link>
          ) : null}
        </div>
      ) : null}
      {point?.calibration ? (
        <>
          <p className="text-sm text-muted-foreground">{texts.calibrationIntro}</p>
          <FreeText question={point.calibration} />
        </>
      ) : null}
      <FreeText question={texts.openQuestion} />
    </section>
  )
}

const MODE_LABELS = { auto: "Flow s'en occupe seul", ask: "Me demande avant", off: "Arrêté" } as const
const euros = (cents: number) => `${cents % 100 ? (cents / 100).toFixed(2).replace(".", ",") : cents / 100} €`

/**
 * L152 — « Remplir mes jours creux » : réglages (réduction maximale, mode, offres par semaine), proposition
 * en attente (Envoyer / Pas maintenant) et compte rendu. Toutes les valeurs sont revalidées côté serveur.
 */
export function GapCard({
  view,
  maxChoices,
  perWeekChoices,
  settingsOnly = false,
  hideJournal = false,
}: {
  /** L153 — sur l'écran des réglages, le journal unique remplace celui de la carte. */
  hideJournal?: boolean
  view: GapView
  maxChoices: readonly number[]
  perWeekChoices: readonly number[]
  /** L156 — dans la ligne « Offres jours creux » : montants et fréquence (le choix et la proposition sont ailleurs). */
  settingsOnly?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const { settings, proposal, summary, journal } = view
  const select = "min-h-11 rounded-lg border border-border bg-background px-2"

  function run(fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) {
    setError(null)
    setInfo(null)
    start(async () => {
      const res = await fn()
      if (!res.ok) return setError(res.error)
      if (res.message) setInfo(res.message)
      router.refresh()
    })
  }

  // Écran 3 de la maquette : le compte rendu passe avant les réglages.
  const report = summary.sent > 0 ? (
    <div className="flex flex-col gap-1">
      {summary.weekRevenueCents > 0 ? (
        <div className="rounded-xl border border-border bg-background p-3">
          <p className="text-2xl font-bold text-foreground">+{euros(summary.weekRevenueCents)}</p>
          <p className="text-sm text-muted-foreground">rapportés cette semaine par les offres de jours creux</p>
        </div>
      ) : (
        <p className="font-bold text-foreground">Aucune réservation cette semaine via les offres de jours creux</p>
      )}
      {hideJournal ? null : <h3 className="mt-2 text-sm font-bold text-muted-foreground">Ce que Flow a fait</h3>}
      {(hideJournal ? [] : journal).map((j) => (
        <p key={`${j.date}-${j.text}`} className="text-muted-foreground">
          {j.text}
          {j.detail ? <small className="block">{j.detail}</small> : null}
        </p>
      ))}
      <p className="text-sm text-foreground">{summary.sentence}</p>
      {summary.learned ? <p className="text-sm text-muted-foreground">Appris de vos {summary.sent} dernières offres</p> : null}
    </div>
  ) : null

  return (
    <section aria-label="Remplir mes jours creux" className={cn(!settingsOnly && flowCardClass, "flex flex-col gap-3")}>
      {settingsOnly ? null : (
        <>
          <FlowBadge>Flow · jours creux</FlowBadge>
          <h2 className="text-xl font-bold tracking-tight text-foreground">Remplir mes jours creux</h2>
          <p className="text-muted-foreground">
            Quand un jour reste à moitié vide, Flow propose à vos clients habituels leur prestation habituelle, à prix réduit. Vous gardez la main sur le montant.
          </p>
          {report}
        </>
      )}
      <div className="flex flex-col gap-2">
        {settingsOnly ? null : (
          <label className="flex min-h-11 items-center justify-between gap-3">
            <span>Flow s&apos;en occupe</span>
            <select className={select} value={settings.mode} disabled={pending} onChange={(e) => run(() => gapSettingsAction({ mode: e.target.value }))}>
              {(Object.keys(MODE_LABELS) as Array<keyof typeof MODE_LABELS>).map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
        )}
        <div role="group" aria-label="Réduction maximale" className="flex min-h-11 flex-wrap items-center justify-between gap-3">
          <span>Réduction maximale</span>
          <span className="flex flex-wrap gap-2">
            {maxChoices.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={settings.maxCents === c}
                disabled={pending}
                onClick={() => run(() => gapSettingsAction({ maxCents: c }))}
                className={cn("min-h-11 rounded-full border px-4 font-semibold", settings.maxCents === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground")}
              >
                {euros(c)}
              </button>
            ))}
          </span>
          <form
            key={settings.maxCents}
            className="flex w-full items-center justify-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const amount = Number(new FormData(e.currentTarget).get("amount"))
              run(() => gapSettingsAction({ maxCents: amount * 100 }))
            }}
          >
            <label className="flex items-center gap-2">
              Autre montant
              <input
                name="amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                step={1}
                required
                defaultValue={maxChoices.includes(settings.maxCents) ? "" : settings.maxCents / 100}
                className={cn(select, "w-20")}
              />
              €
            </label>
            <button type="submit" disabled={pending} className="min-h-11 rounded-full border border-border bg-background px-4 font-semibold text-foreground">
              Valider
            </button>
          </form>
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>Offres par semaine, au plus</span>
          <select className={select} value={settings.perWeek} disabled={pending} onChange={(e) => run(() => gapSettingsAction({ perWeek: Number(e.target.value) }))}>
            {perWeekChoices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">Un même client reçoit au plus une offre par mois.</p>
        <p className="text-sm text-muted-foreground">Flow ne descend jamais sous le prix que vous avez fixé moins cette réduction. Vous pouvez tout arrêter d&apos;un toucher.</p>
      </div>
      {view.blocked ? (
        <p role="status" className="rounded-xl border border-border bg-muted p-3 text-sm text-foreground">
          {view.blocked}
        </p>
      ) : null}
      {proposal && !settingsOnly ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
          <p className="font-bold text-foreground">
            Le {proposal.label} a encore de la place : proposer {euros(proposal.discountCents)} de réduction à {proposal.count} client{proposal.count > 1 ? "s" : ""} ?
          </p>
          <p className="text-sm text-muted-foreground">Exemple de message :</p>
          <MessageBox message={proposal.example} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} onClick={() => run(() => gapSendAction(proposal.id))} className={btnPrimary}>
              Envoyer
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => gapDeclineAction(proposal.id))} className={btnOutline}>
              Pas maintenant
            </button>
          </div>
        </div>
      ) : null}
      {info ? (
        <p aria-live="polite" className="text-sm text-foreground">
          {info}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}

/** Ligne de réglage « Point du jour » (heure, SMS, activé). */
export function DailySettingsRow({ enabled, time, sms, smsPossible }: { enabled: boolean; time: string; sms: boolean; smsPossible: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [t, setT] = useState(time)
  const [s, setS] = useState(sms && smsPossible)
  const [on, setOn] = useState(enabled)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const row = "flex min-h-14 w-full items-center justify-between gap-3 border-b border-border py-2 text-left"
  function save() {
    setError(null)
    start(async () => {
      const res = await updateDailySettingsAction({ enabled: on, time: t, sms: smsPossible && s })
      if (!res.ok) return setError(res.error)
      setOpen(false)
      router.refresh()
    })
  }
  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => setOpen((o) => !o)} className={row} aria-expanded={open}>
        <span className="text-base text-foreground">Point du jour</span>
        <span className="flex items-center text-sm font-semibold text-primary">
          {enabled ? `${time} · SMS ${sms ? "oui" : "non"}` : "Désactivé"}
          <ChevronRight className="size-4" aria-hidden="true" />
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-2 border-b border-border py-3">
          <label className="flex min-h-11 items-center justify-between gap-3">
            <span>Activé</span>
            <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-6 accent-primary" />
          </label>
          <label className="flex min-h-11 items-center justify-between gap-3">
            <span>Heure</span>
            <input type="time" step={900} value={t} onChange={(e) => setT(e.target.value)} className="min-h-11 rounded-lg border border-border bg-background px-2" />
          </label>
          {smsPossible ? (
            <label className="flex min-h-11 items-center justify-between gap-3">
              <span className="flex flex-col">
                <span>Me prévenir par SMS</span>
                <span className="text-sm text-muted-foreground">1 SMS par matin = 1 crédit SMS</span>
              </span>
              <input type="checkbox" checked={s} onChange={(e) => setS(e.target.checked)} className="size-6 accent-primary" />
            </label>
          ) : (
            <p className="text-sm text-muted-foreground">Sans crédit SMS, le point du jour s&apos;affiche seulement ici.</p>
          )}
          <button type="button" onClick={save} disabled={pending} className={btnPrimary}>
            Enregistrer
          </button>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
