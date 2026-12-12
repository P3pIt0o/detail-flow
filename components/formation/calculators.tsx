"use client"

import { useMemo, useState, useTransition } from "react"
import {
  DEFAULT_CONTRIBUTION_BP,
  clampContributionBp,
  computeCeramicPrice,
  computeHourlyRate,
  computeTravelFee,
  formatEuroCents,
  parseEuroInput,
} from "@/lib/formation/calculators"
import { saveAnswerAction } from "@/app/marketing/formation/actions"
import type { CalculatorId } from "@/lib/formation/types"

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

function num(raw: string): number {
  const n = Number(raw.replace(",", ".").replace(/\s/g, ""))
  return Number.isFinite(n) ? n : Number.NaN
}

/** Bouton + phrase obligatoire sous chaque outil : les réponses sont gardées sur le compte. */
function Keep({ onSave, disabled }: { onSave: () => Promise<boolean>; disabled: boolean }) {
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [pending, start] = useTransition()
  return (
    <div className="mt-5 flex flex-col gap-2">
      <button
        type="button"
        disabled={disabled || pending}
        className="fm-btn disabled:opacity-50"
        onClick={() => start(async () => setState((await onSave()) ? "ok" : "ko"))}
      >
        Garder ce résultat
      </button>
      <p role="status" className="min-h-5 text-sm" style={{ color: state === "ko" ? "#b42318" : "var(--fm-ok)" }}>
        {state === "ok" ? "C'est gardé sur ton compte." : state === "ko" ? "Impossible de garder ce résultat pour le moment." : ""}
      </p>
      <p className="fm-muted text-sm">Tes réponses sont gardées sur ton compte. Si tu ouvres ton espace DetailFlow, Flow s&apos;en sert pour le préparer.</p>
    </div>
  )
}

function HourlyRate({ signedIn }: { signedIn: boolean }) {
  const [charges, setCharges] = useState("400")
  const [revenu, setRevenu] = useState("2000")
  const [taux, setTaux] = useState("21,2")
  const [heures, setHeures] = useState("80")
  const input = useMemo(() => {
    const c = parseEuroInput(charges)
    const r = parseEuroInput(revenu)
    const t = num(taux)
    return { c, r, tauxBp: Number.isFinite(t) ? clampContributionBp(Math.round(t * 100)) : Number.NaN, h: num(heures) }
  }, [charges, revenu, taux, heures])
  const result = input.c !== null && input.r !== null ? computeHourlyRate({ chargesCents: input.c, revenuCents: input.r, tauxBp: input.tauxBp, heures: input.h }) : null
  return (
    <div className="fm-card p-5">
      <p className="fm-muted mb-4 text-sm">Les chiffres préremplis sont des exemples : remplace-les par les tiens.</p>
      <div className="flex flex-col gap-4">
        <Field label="Tes charges du mois" suffix="€" value={charges} onChange={setCharges} hint="Assurance, produits, carburant, téléphone, logiciel." />
        <Field label="Le revenu net que tu veux" suffix="€ par mois" value={revenu} onChange={setRevenu} />
        <Field
          label="Taux de cotisations"
          suffix="%"
          value={taux}
          onChange={setTaux}
          hint={`${(DEFAULT_CONTRIBUTION_BP / 100).toLocaleString("fr-FR")} % = micro, prestations de services BIC 2026. Modifiable, plafonné à 90 %.`}
        />
        <Field label="Heures facturées par mois" suffix="h" value={heures} onChange={setHeures} inputMode="numeric" hint="Pas les heures travaillées : le trajet et les devis ne sont pas facturés." />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {result ? (
          <>
            <p className="fm-muted text-sm">Ton taux horaire minimal</p>
            <p className="text-3xl font-extrabold">{formatEuroCents(result.rateCents)} <span className="text-base font-semibold">de l&apos;heure</span></p>
            <p className="fm-muted mt-2 text-sm">
              Sans les cotisations : {formatEuroCents(result.rateWithoutContributionCents)}, soit {formatEuroCents(result.gapCents)} de moins à chaque heure.
            </p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Indique au moins une heure facturée et des montants valides pour voir le résultat.</p>
        )}
      </div>
      {signedIn ? (
        <Keep
          disabled={!result || input.c === null || input.r === null}
          onSave={async () =>
            (await saveAnswerAction("taux-horaire", { chargesCents: input.c, revenuCents: input.r, tauxBp: result!.tauxBp, heures: input.h, resultCents: result!.rateCents })).ok
          }
        />
      ) : null}
    </div>
  )
}

function Ceramic() {
  const [produit, setProduit] = useState("80")
  const [minutes, setMinutes] = useState("240")
  const [taux, setTaux] = useState("40")
  const p = parseEuroInput(produit)
  const t = parseEuroInput(taux)
  const r = p !== null && t !== null ? computeCeramicPrice({ productCostCents: p, laborMinutes: num(minutes), hourlyRateCents: t }) : null
  return (
    <div className="fm-card p-5">
      <p className="fm-muted mb-4 text-sm">Les chiffres préremplis sont des exemples : remplace-les par les tiens.</p>
      <div className="flex flex-col gap-4">
        <Field label="Coût du produit utilisé" suffix="€" value={produit} onChange={setProduit} hint="La quantité réellement utilisée, pas le flacon entier." />
        <Field label="Temps total" suffix="minutes" value={minutes} onChange={setMinutes} inputMode="numeric" hint="Préparation, polissage éventuel, application, contrôle." />
        <Field label="Ton taux horaire" suffix="€ par heure" value={taux} onChange={setTaux} />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {r ? (
          <>
            <p className="fm-muted text-sm">Prix de la céramique</p>
            <p className="text-3xl font-extrabold">{formatEuroCents(r.totalCents)}</p>
            <p className="fm-muted mt-2 text-sm">Produit {formatEuroCents(r.productCents)} + main-d&apos;œuvre {formatEuroCents(r.laborCents)}</p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Entre des montants et un temps valides pour voir le prix.</p>
        )}
      </div>
    </div>
  )
}

function Travel({ signedIn }: { signedIn: boolean }) {
  const [km, setKm] = useState("20")
  const [kmCost, setKmCost] = useState("0,50")
  const [free, setFree] = useState("10")
  const [minutes, setMinutes] = useState("30")
  const [taux, setTaux] = useState("40")
  const c = parseEuroInput(kmCost)
  const t = parseEuroInput(taux)
  const r = c !== null && t !== null ? computeTravelFee({ distanceKm: num(km), costPerKmCents: c, freeKm: num(free), travelMinutes: num(minutes), hourlyRateCents: t }) : null
  return (
    <div className="fm-card p-5">
      <p className="fm-muted mb-4 text-sm">Les chiffres préremplis sont des exemples : remplace-les par les tiens.</p>
      <div className="flex flex-col gap-4">
        <Field label="Distance jusqu'au client (aller)" suffix="km" value={km} onChange={setKm} />
        <Field label="Coût de ton kilomètre" suffix="€ par km" value={kmCost} onChange={setKmCost} />
        <Field label="Zone offerte (aller-retour)" suffix="km" value={free} onChange={setFree} />
        <Field label="Temps de trajet facturé" suffix="minutes" value={minutes} onChange={setMinutes} inputMode="numeric" hint="0 si tu ne factures pas le temps de trajet." />
        <Field label="Ton taux horaire" suffix="€ par heure" value={taux} onChange={setTaux} />
      </div>
      <div className="fm-result mt-5 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fm-blue) 10%, transparent)" }} aria-live="polite">
        {r ? (
          <>
            <p className="fm-muted text-sm">Frais de déplacement à facturer</p>
            <p className="text-3xl font-extrabold">{formatEuroCents(r.totalCents)}</p>
            <p className="fm-muted mt-2 text-sm">{r.billedKm} km facturés : {formatEuroCents(r.kmCents)}, temps de trajet : {formatEuroCents(r.timeCents)}</p>
          </>
        ) : (
          <p className="fm-muted text-[15px]">Entre des valeurs positives pour voir les frais.</p>
        )}
      </div>
      {signedIn ? (
        <Keep
          disabled={!r}
          onSave={async () => (await saveAnswerAction("deplacement", { zoneKm: num(free), fraisCents: r!.totalCents })).ok}
        />
      ) : null}
    </div>
  )
}

export function Calculator({ id, signedIn }: { id: CalculatorId; signedIn: boolean }) {
  if (id === "taux-horaire") return <HourlyRate signedIn={signedIn} />
  if (id === "ceramique") return <Ceramic />
  return <Travel signedIn={signedIn} />
}
