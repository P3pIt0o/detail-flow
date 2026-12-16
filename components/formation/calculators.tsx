"use client"

import { useMemo, useState, useTransition } from "react"
import {
  DEFAULT_CONTRIBUTION_BP,
  autoSavePayload,
  clampContributionBp,
  computeCeramicPrice,
  computeHourlyRate,
  computeTravelFee,
  formatEuroCents,
  parseDecimalInput,
  parseEuroInput,
} from "@/lib/formation/calculators"
import { saveAnswerAction } from "@/app/marketing/formation/actions"
import { useSaveOnLeave } from "./save-on-leave"
import { CountUp } from "./count-up"
import type { Answers, CalculatorId } from "@/lib/formation/types"

const COTISATIONS_URL = "https://entreprendre.service-public.gouv.fr/vosdroits/F36232"

/** Nombre → texte de champ, à la française. */
const toField = (n: number) => String(n).replace(".", ",")

function Field({ label, hint, value, onChange, suffix, inputMode = "decimal" }: { label: string; hint?: string; value: string; onChange: (v: string) => void; suffix?: string; inputMode?: "decimal" | "numeric" }) {
  return (
    <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
      {label}
      <span className="flex items-center gap-2">
        <input className="fm-field" inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} />
        {suffix ? <span className="fm-muted text-[15px] font-normal">{suffix}</span> : null}
      </span>
      {hint ? <span className="fm-muted text-sm font-normal">{hint}</span> : null}
    </label>
  )
}

/**
 * Champs d'un calculateur : `touched` reste faux tant que la personne n'a rien saisi (les exemples ne sont pas les siens).
 * `own` : les champs qui n'affichent plus un exemple ; `reloaded` : ceux qui le sont dès l'ouverture.
 */
function useFields<T extends Record<string, string>>(initial: T, reloaded: string[]) {
  const [values, setValues] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [own, setOwn] = useState<ReadonlySet<string>>(() => new Set(reloaded))
  const fields = Object.keys(initial)
  const set = (k: keyof T & string) => (v: string) => {
    setTouched(true)
    setOwn((prev) => new Set(prev).add(k))
    setValues((prev) => ({ ...prev, [k]: v }))
  }
  /** « Garder » : la personne a relu tous les chiffres affichés. */
  const confirm = () => setOwn(new Set(fields))
  return { values, set, touched, fields, own, confirm }
}

function Examples({ saved }: { saved: boolean }) {
  return <p className="fm-muted mb-4 text-sm">{saved ? "Voici les chiffres que tu as gardés." : "Les chiffres préremplis sont des exemples : remplace-les par les tiens."}</p>
}

/** Bouton + phrase obligatoire sous chaque outil : les réponses sont gardées sur le compte. */
function Keep({ onSave, disabled, remind }: { onSave: () => Promise<boolean>; disabled: boolean; remind: boolean }) {
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [pending, start] = useTransition()
  return (
    <div className="mt-5 flex flex-col gap-2">
      <button
        type="button"
        disabled={disabled || pending}
        className="fm-btn fm-btn-sec disabled:opacity-50"
        onClick={() => start(async () => setState((await onSave()) ? "ok" : "ko"))}
      >
        Garder ce résultat
      </button>
      {remind ? <p className="text-sm font-semibold">Il reste des chiffres d&apos;exemple : remplace-les, ou appuie sur « Garder ce résultat ».</p> : null}
      <p role="status" className="min-h-5 text-sm" style={{ color: state === "ko" ? "var(--fm-danger)" : "var(--fm-ok)" }}>
        {state === "ok" ? "C'est gardé sur ton compte." : state === "ko" ? "Impossible de garder ce résultat pour le moment." : ""}
      </p>
      <p className="fm-muted text-sm">Tes réponses sont gardées sur ton compte. Si tu ouvres ton espace DetailFlow, Flow peut ajouter tes formules à tes prestations, avec ton accord.</p>
    </div>
  )
}

function HourlyRate({ signedIn, answers }: { signedIn: boolean; answers: Answers }) {
  const saved = answers["taux-horaire"]
  const { values, set, touched, fields, own, confirm } = useFields(
    {
      charges: saved ? toField(saved.chargesCents / 100) : "400",
      revenu: saved ? toField(saved.revenuCents / 100) : "2000",
      taux: saved ? toField(saved.tauxBp / 100) : "21,2",
      heures: saved ? toField(saved.heures) : "80",
    },
    // Le taux de cotisations prérempli est le taux légal sourcé, pas un exemple.
    saved ? ["charges", "revenu", "taux", "heures"] : ["taux"],
  )
  const input = useMemo(() => {
    const c = parseEuroInput(values.charges)
    const r = parseEuroInput(values.revenu)
    const t = parseDecimalInput(values.taux)
    return { c, r, tauxBp: Number.isFinite(t) ? clampContributionBp(Math.round(t * 100)) : Number.NaN, h: parseDecimalInput(values.heures) }
  }, [values])
  const result = input.c !== null && input.r !== null ? computeHourlyRate({ chargesCents: input.c, revenuCents: input.r, tauxBp: input.tauxBp, heures: input.h }) : null
  const payload = touched && result ? { chargesCents: input.c, revenuCents: input.r, tauxBp: result.tauxBp, heures: input.h, resultCents: result.rateCents } : null
  const auto = autoSavePayload(payload, fields, own)
  const leave = useSaveOnLeave("taux-horaire", signedIn ? auto : null)
  return (
    <div className="fm-card p-5" onBlur={leave.onBlur}>
      <Examples saved={!!saved} />
      <div className="flex flex-col gap-4">
        <Field label="Tes charges du mois" suffix="€" value={values.charges} onChange={set("charges")} hint="Assurance, produits, carburant, téléphone, logiciel." />
        <Field label="Le revenu net que tu veux" suffix="€ par mois" value={values.revenu} onChange={set("revenu")} />
        <Field
          label="Taux de cotisations"
          suffix="%"
          value={values.taux}
          onChange={set("taux")}
          hint={`${(DEFAULT_CONTRIBUTION_BP / 100).toLocaleString("fr-FR")} % = micro, prestations de services BIC 2026. Modifiable, plafonné à 90 %.`}
        />
        <a href={COTISATIONS_URL} target="_blank" rel="noopener noreferrer" className="fm-link inline-flex min-h-12 items-center text-sm underline" style={{ color: "var(--fm-blue)" }}>
          Source : service-public.gouv.fr
        </a>
        <Field label="Heures facturées par mois" suffix="h" value={values.heures} onChange={set("heures")} inputMode="numeric" hint="Pas les heures travaillées : le trajet et les devis ne sont pas facturés." />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {result ? (
          <>
            <p className="fm-muted text-sm">Ton taux horaire repère</p>
            <p className="text-3xl font-extrabold"><CountUp cents={result.rateCents} /> <span className="text-base font-semibold">de l&apos;heure</span></p>
            <p className="fm-muted mt-2 text-sm">
              Sans les cotisations : {formatEuroCents(result.rateWithoutContributionCents)}, soit {formatEuroCents(result.gapCents)} de moins à chaque heure.
            </p>
            <p className="fm-muted mt-2 text-[15px]">
              Les cotisations sont comptées sur ton revenu, pas sur la part qui paie tes charges : garde une marge.
            </p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Indique au moins une heure facturée, un taux de cotisations (chiffres seuls) et des montants valides pour voir le résultat.</p>
        )}
      </div>
      {signedIn ? (
        <Keep
          disabled={!touched || !payload}
          remind={!!payload && !auto}
          onSave={async () => {
            const { ok } = await saveAnswerAction("taux-horaire", payload)
            if (ok) confirm()
            if (ok) leave.markSaved(payload)
            return ok
          }}
        />
      ) : null}
    </div>
  )
}

function Ceramic({ signedIn, answers }: { signedIn: boolean; answers: Answers }) {
  const saved = answers.ceramique
  const { values, set, touched, fields, own, confirm } = useFields(
    {
      produit: saved ? toField(saved.productCents / 100) : "80",
      minutes: saved ? toField(saved.minutes) : "240",
      taux: saved ? toField(saved.hourlyRateCents / 100) : "40",
    },
    saved ? ["produit", "minutes", "taux"] : [],
  )
  const p = parseEuroInput(values.produit)
  const t = parseEuroInput(values.taux)
  const r = p !== null && t !== null ? computeCeramicPrice({ productCostCents: p, laborMinutes: parseDecimalInput(values.minutes), hourlyRateCents: t }) : null
  const payload = touched && r ? { productCents: p, minutes: parseDecimalInput(values.minutes), hourlyRateCents: t, totalCents: r.totalCents } : null
  const auto = autoSavePayload(payload, fields, own)
  const leave = useSaveOnLeave("ceramique", signedIn ? auto : null)
  return (
    <div className="fm-card p-5" onBlur={leave.onBlur}>
      <Examples saved={!!saved} />
      <div className="flex flex-col gap-4">
        <Field label="Coût du produit utilisé" suffix="€" value={values.produit} onChange={set("produit")} hint="La quantité réellement utilisée, pas le flacon entier." />
        <Field label="Temps total" suffix="minutes" value={values.minutes} onChange={set("minutes")} inputMode="numeric" hint="Préparation, polissage éventuel, application, contrôle." />
        <Field label="Ton taux horaire" suffix="€ par heure" value={values.taux} onChange={set("taux")} />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {r ? (
          <>
            <p className="fm-muted text-sm">Prix de la céramique</p>
            <p className="text-3xl font-extrabold"><CountUp cents={r.totalCents} /></p>
            <p className="fm-muted mt-2 text-sm">Produit {formatEuroCents(r.productCents)} + main-d&apos;œuvre {formatEuroCents(r.laborCents)}</p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Entre des montants et un temps valides pour voir le prix.</p>
        )}
      </div>
      {signedIn ? (
        <Keep
          disabled={!touched || !payload}
          remind={!!payload && !auto}
          onSave={async () => {
            const { ok } = await saveAnswerAction("ceramique", payload)
            if (ok) confirm()
            if (ok) leave.markSaved(payload)
            return ok
          }}
        />
      ) : null}
    </div>
  )
}

function Travel({ signedIn, answers }: { signedIn: boolean; answers: Answers }) {
  const saved = answers.deplacement
  const { values, set, touched, fields, own, confirm } = useFields(
    {
      km: "20",
      kmCost: "0,50",
      free: saved ? toField(saved.zoneKm) : "10",
      minutes: "30",
      taux: "40",
    },
    // Seule la zone offerte est gardée : les autres champs redeviennent des exemples à la réouverture.
    saved ? ["free"] : [],
  )
  const c = parseEuroInput(values.kmCost)
  const t = parseEuroInput(values.taux)
  const r = c !== null && t !== null ? computeTravelFee({ distanceKm: parseDecimalInput(values.km), costPerKmCents: c, freeKm: parseDecimalInput(values.free), travelMinutes: parseDecimalInput(values.minutes), hourlyRateCents: t }) : null
  const payload = touched && r ? { zoneKm: parseDecimalInput(values.free), fraisCents: r.totalCents } : null
  const auto = autoSavePayload(payload, fields, own)
  const leave = useSaveOnLeave("deplacement", signedIn ? auto : null)
  return (
    <div className="fm-card p-5" onBlur={leave.onBlur}>
      <Examples saved={false} />
      {saved ? <p className="mb-4 text-[15px] font-semibold">Ton dernier résultat gardé : {formatEuroCents(saved.fraisCents)}</p> : null}
      <div className="flex flex-col gap-4">
        <Field label="Distance jusqu'au client (aller)" suffix="km" value={values.km} onChange={set("km")} />
        <Field label="Coût de ton kilomètre" suffix="€ par km" value={values.kmCost} onChange={set("kmCost")} />
        <Field label="Zone offerte (aller-retour)" suffix="km" value={values.free} onChange={set("free")} />
        <Field label="Temps de trajet facturé" suffix="minutes" value={values.minutes} onChange={set("minutes")} inputMode="numeric" hint="0 si tu ne factures pas le temps de trajet." />
        <Field label="Ton taux horaire" suffix="€ par heure" value={values.taux} onChange={set("taux")} />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {r ? (
          <>
            <p className="fm-muted text-sm">Frais de déplacement à facturer</p>
            <p className="text-3xl font-extrabold"><CountUp cents={r.totalCents} /></p>
            <p className="fm-muted mt-2 text-sm">{String(r.billedKm).replace(".", ",")} km facturés : {formatEuroCents(r.kmCents)}, temps de trajet : {formatEuroCents(r.timeCents)}</p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Entre des valeurs positives pour voir les frais.</p>
        )}
      </div>
      {signedIn ? (
        <Keep
          disabled={!touched || !payload}
          remind={!!payload && !auto}
          onSave={async () => {
            const { ok } = await saveAnswerAction("deplacement", payload)
            if (ok) confirm()
            if (ok) leave.markSaved(payload)
            return ok
          }}
        />
      ) : null}
    </div>
  )
}

export function Calculator({ id, signedIn, answers = {} }: { id: CalculatorId; signedIn: boolean; answers?: Answers }) {
  if (id === "taux-horaire") return <HourlyRate signedIn={signedIn} answers={answers} />
  if (id === "ceramique") return <Ceramic signedIn={signedIn} answers={answers} />
  return <Travel signedIn={signedIn} answers={answers} />
}
