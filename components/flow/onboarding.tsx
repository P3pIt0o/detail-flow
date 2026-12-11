"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { finishSetupAction } from "@/app/admin/(dashboard)/flow/mise-en-route-actions"
import { LINE_LABELS, stoppedBySetup, type LineKey, type SetupAnswers } from "@/lib/flow/lines"
import { COMING_SOON } from "@/lib/flow/social/messages"

type Choice = { value: string; label: string; sentence: string; advised?: boolean }

/** N'annonce que ce que la formule contient ; les horaires ne valent que pour les relances et les offres automatiques. */
export function clientsSentence(locked: readonly LineKey[] = []): string {
  const parts = [
    "rappels d'entretien",
    "messages aux clients pas revenus",
    "offres à prix réduit les jours creux (dans la limite réglée dans « Réglages »)",
    "messages en cas de pluie ou de gel",
    ...(locked.includes("reviews") ? [] : ["demandes d'avis"]),
    ...(locked.includes("quote") ? [] : ["relances de devis"]),
    ...(locked.includes("thanks") ? [] : ["remerciements"]),
  ]
  const list = `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`
  return `${list.charAt(0).toUpperCase()}${list.slice(1)}. Les relances et les offres envoyées automatiquement partent entre 9 h et 19 h, avec un lien pour se désinscrire.`
}

export const SETUP_QUESTIONS: Array<{ key: keyof SetupAnswers; title: string; sentence: string; choices: Choice[] }> = [
  {
    key: "pros",
    title: "Voulez-vous que Flow vous trouve des clients pros ?",
    sentence: "Des professionnels et des entreprises près de chez vous.",
    choices: [
      { value: "yes", label: "Oui", sentence: "Rien ne part sans votre accord", advised: true },
      { value: "no", label: "Non, pas pour l'instant", sentence: "Vous pourrez changer d'avis à tout moment" },
    ],
  },
  {
    key: "clients",
    title: "Flow peut-il écrire à vos clients tout seul ?",
    sentence: clientsSentence(),
    choices: [
      { value: "auto", label: "Oui, tout seul", sentence: "Vous voyez ensuite ce qu'il a envoyé" },
      { value: "ask", label: "Oui, mais je valide avant", sentence: "Un toucher pour envoyer, depuis votre téléphone", advised: true },
      { value: "no", label: "Non, pas pour l'instant", sentence: "Vous pourrez changer d'avis à tout moment" },
    ],
  },
  {
    key: "instagram",
    title: "Flow peut-il publier sur Instagram tout seul ?",
    sentence: "Une publication par semaine avec vos photos, une fois votre compte connecté.",
    choices: [
      { value: "auto", label: "Oui, tout seul", sentence: "Vous voyez ensuite ce qu'il a publié" },
      { value: "ask", label: "Oui, mais je valide avant", sentence: "Vous relisez chaque publication", advised: true },
      { value: "no", label: "Non, pas pour l'instant", sentence: "Vous pourrez changer d'avis à tout moment" },
    ],
  },
]

/** L156 — mise en route : 3 questions, une par écran, « Passer » sans aucun effet. */
export function FlowSetup({
  autoNow = [],
  instagramSoon = false,
  locked = [],
}: {
  autoNow?: LineKey[]
  instagramSoon?: boolean
  /** Lignes hors formule : ni annoncées ni réglées. */
  locked?: LineKey[]
}) {
  const router = useRouter()
  /** Envois automatiques que les réponses arrêteraient : confirmés avant d'appliquer. */
  const [stopping, setStopping] = useState<LineKey[]>([])
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Partial<Record<keyof SetupAnswers, string>>>({})
  const [errors, setErrors] = useState<string[]>([])
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  const base = SETUP_QUESTIONS[step]
  // Publication pas encore ouverte : « Bientôt », sans promettre de publier seul.
  const soon = base.key === "instagram" && instagramSoon
  const q = soon
    ? { ...base, sentence: `Bientôt : ${COMING_SOON} ${base.sentence}`, choices: base.choices.filter((c) => c.value !== "auto") }
    : base.key === "clients"
      ? { ...base, sentence: clientsSentence(locked) }
      : base
  const value = answers[q.key]

  const finish = (payload: unknown) =>
    start(async () => {
      const r = await finishSetupAction(payload)
      if (!r.ok) return setErrors([r.error ?? "Enregistrement impossible."])
      // Une ligne refusée (formule, lien d'avis absent) reste telle quelle : on le dit avant de continuer.
      if (r.errors?.length) {
        setDone(true)
        return setErrors(r.errors)
      }
      router.refresh()
    })

  const next = () => {
    if (step < SETUP_QUESTIONS.length - 1) return setStep(step + 1)
    const stopped = stoppedBySetup(autoNow, answers as SetupAnswers)
    if (stopped.length > 0) return setStopping(stopped)
    finish(answers)
  }

  if (stopping.length > 0 && !done) {
    return (
      <section className="flex flex-col gap-3">
        <h1 className="text-xl font-bold text-foreground">Ces envois partent aujourd&apos;hui tout seuls</h1>
        <p className="text-base text-muted-foreground">Avec vos réponses, ils ne partiront plus sans vous :</p>
        <ul className="list-disc pl-5 text-base font-semibold text-foreground">
          {stopping.map((k) => (
            <li key={k}>{LINE_LABELS[k]}</li>
          ))}
        </ul>
        {errors.map((e) => (
          <p key={e} role="alert" className="text-sm font-semibold text-destructive">
            {e}
          </p>
        ))}
        <button type="button" disabled={pending} className={btnPrimary} onClick={() => finish(answers)}>
          Appliquer mes réponses
        </button>
        <button type="button" disabled={pending} className={btnOutline} onClick={() => finish(null)}>
          Garder mes réglages actuels
        </button>
      </section>
    )
  }

  if (done) {
    return (
      <section className="flex flex-col gap-3">
        <h1 className="text-xl font-bold text-foreground">Flow est réglé</h1>
        <p className="text-base text-muted-foreground">Ces réglages n&apos;ont pas pu être appliqués :</p>
        {errors.map((e) => (
          <p key={e} role="alert" className="text-sm font-semibold text-foreground">
            {e}
          </p>
        ))}
        <button type="button" className={btnPrimary} onClick={() => router.refresh()}>
          Continuer
        </button>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex justify-center gap-2" aria-hidden="true">
        {SETUP_QUESTIONS.map((x, i) => (
          <span key={x.key} className={cn("h-1.5 w-10 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
      <p className="text-sm font-bold uppercase tracking-wide text-primary">
        Question {step + 1} sur {SETUP_QUESTIONS.length}
      </p>
      <h1 className="text-2xl font-bold tracking-tight text-foreground text-balance">{q.title}</h1>
      <p className="text-base text-muted-foreground">{q.sentence}</p>
      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="sr-only">{q.title}</legend>
        {q.choices.map((c) => (
          <label
            key={c.value}
            className={cn("flex min-h-16 cursor-pointer items-start gap-3 rounded-2xl border border-border p-4", value === c.value && "border-primary bg-primary/10")}
          >
            <input
              type="radio"
              name={q.key}
              className="mt-1 size-5 accent-primary"
              checked={value === c.value}
              onChange={() => setAnswers((a) => ({ ...a, [q.key]: c.value }))}
            />
            <span className="min-w-0">
              <span className="block text-base font-semibold text-foreground">
                {c.label}
                {c.advised ? <span className="ml-2 rounded-md bg-primary px-2 py-0.5 text-sm text-primary-foreground">Conseillé</span> : null}
              </span>
              <span className="block text-sm text-muted-foreground">{c.sentence}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {errors.map((e) => (
        <p key={e} role="alert" className="text-sm font-semibold text-destructive">
          {e}
        </p>
      ))}
      <button type="button" disabled={pending} onClick={() => finish(null)} className="min-h-11 text-sm font-semibold text-muted-foreground">
        Passer, je réglerai plus tard
      </button>
      <button
        type="button"
        disabled={pending || !value}
        onClick={next}
        className={btnPrimary}
      >
        {step < SETUP_QUESTIONS.length - 1 ? "Suivant" : "Terminer"}
      </button>
    </section>
  )
}
