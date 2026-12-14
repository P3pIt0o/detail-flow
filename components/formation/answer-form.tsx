"use client"

import { useRef, useState, useTransition } from "react"
import { saveAnswerAction } from "@/app/marketing/formation/actions"
import { formulasToKeep, readFormulaRow } from "@/lib/formation/calculators"
import { useSaveOnLeave } from "./save-on-leave"
import { FirstClient } from "./first-client"
import type { Answers, Formula } from "@/lib/formation/types"

const OPTIONS: Record<string, { key: "statut" | "assurance" | "page-reservation";label: string; options: Array<[string, string]> }> = {
  statut: { key: "statut", label: "Ton statut", options: [["micro", "Micro-entreprise"], ["societe", "Société"], ["autre", "Autre statut"], ["pas-encore", "Pas encore choisi"]] },
  obligations: { key: "assurance", label: "Ton assurance", options: [["oui", "En place"], ["en-cours", "En cours"], ["non", "Pas encore"]] },
  "page-reservation": { key: "page-reservation", label: "Ta page de réservation", options: [["oui", "Ouverte"], ["non", "Pas encore"]] },
}

function SaveLine({ state }: { state: "idle" | "ok" | "ko" }) {
  return (
    <p role="status" className="min-h-5 text-sm" style={{ color: state === "ko" ? "var(--fm-danger)" : "var(--fm-ok)" }}>
      {state === "ok" ? "C'est gardé sur ton compte." : state === "ko" ? "Impossible de garder cette réponse pour le moment." : ""}
    </p>
  )
}

const KEEP = "Tes réponses sont gardées sur ton compte. Si tu ouvres ton espace DetailFlow, Flow peut ajouter tes formules à tes prestations, avec ton accord."

function Choice({ stepKey, answers }: { stepKey: string; answers: Answers }) {
  const cfg = OPTIONS[stepKey]
  const [value, setValue] = useState<string | null>((answers[cfg.key] as string | undefined) ?? null)
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [, start] = useTransition()
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-semibold">{cfg.label}</legend>
      <div className="flex flex-col gap-2">
        {cfg.options.map(([v, label]) => (
          <label key={v} className="fm-card flex min-h-12 cursor-pointer items-center gap-3 px-4 text-[16px]" style={value === v ? { borderColor: "var(--fm-blue)" } : undefined}>
            <input
              type="radio"
              name={cfg.key}
              checked={value === v}
              onChange={() => {
                setValue(v)
                start(async () => setState((await saveAnswerAction(cfg.key, v)).ok ? "ok" : "ko"))
              }}
            />
            {label}
          </label>
        ))}
      </div>
      <SaveLine state={state} />
      <p className="fm-muted text-sm">{KEEP}</p>
    </fieldset>
  )
}

const TEXTS = {
  materiel: { label: "Ton matériel actuel et ce que tu achètes en premier", button: "Garder ma liste" },
  objectifs: { label: "Tes objectifs pour les mois qui viennent", button: "Garder mes objectifs" },
} as const

function TextAnswer({ answers, answerKey }: { answers: Answers; answerKey: keyof typeof TEXTS }) {
  const [text, setText] = useState(answers[answerKey] ?? "")
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [pending, start] = useTransition()
  const leave = useSaveOnLeave(answerKey, text.trim() && text !== (answers[answerKey] ?? "") ? text : null)
  return (
    <div className="flex flex-col gap-2" onBlur={leave.onBlur}>
      <label className="text-[15px] font-semibold" htmlFor={`fm-${answerKey}`}>{TEXTS[answerKey].label}</label>
      <textarea id={`fm-${answerKey}`} className="fm-field py-3" rows={4} maxLength={400} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="fm-btn fm-btn-sec disabled:opacity-50" disabled={pending || !text.trim()} onClick={() => start(async () => {
        const { ok } = await saveAnswerAction(answerKey, text)
        if (ok) leave.markSaved(text)
        setState(ok ? "ok" : "ko")
      })}>
        {TEXTS[answerKey].button}
      </button>
      <SaveLine state={state} />
      <p className="fm-muted text-sm">{KEEP}</p>
    </div>
  )
}

function Formules({ answers }: { answers: Answers }) {
  const start0: Array<{ nom: string; contenu: string; prix: string; duree: string }> = (answers.formules ?? []).map((f) => ({ nom: f.nom, contenu: f.contenu, prix: String(f.prixCents / 100).replace(".", ","), duree: String(f.dureeMin) }))
  const [rows, setRows] = useState(start0.length ? start0 : [{ nom: "", contenu: "", prix: "", duree: "" }])
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [pending, start] = useTransition()
  const set = (i: number, k: "nom" | "contenu" | "prix" | "duree", v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  // Par ligne, la version déjà gardée : un champ vidé un instant ne supprime pas la formule.
  const kept = useRef<Array<Formula | null>>(answers.formules ?? [])
  const ready = formulasToKeep(rows, kept.current)
  const remember = () => {
    kept.current = rows.map((r, i) => formulasToKeep([r], [kept.current[i] ?? null])?.[0] ?? null)
  }
  const [edited, setEdited] = useState(false)
  const leave = useSaveOnLeave("formules", edited ? ready : null)
  return (
    <div
      className="flex flex-col gap-4"
      onBlur={(e) => {
        leave.onBlur(e)
        if (edited && !e.currentTarget.contains(e.relatedTarget)) remember()
      }}
      onChange={() => setEdited(true)}
    >
      {rows.map((r, i) => (
        <div key={i} className="fm-card flex flex-col gap-3 p-4">
          <p className="text-[15px] font-semibold">Formule {i + 1}</p>
          <input aria-label={`Nom de la formule ${i + 1}`} placeholder="Nom (ex. Essentiel)" className="fm-field" maxLength={60} value={r.nom} onChange={(e) => set(i, "nom", e.target.value)} />
          <textarea aria-label={`Contenu de la formule ${i + 1}`} placeholder="Ce qui est inclus" className="fm-field py-3" rows={2} maxLength={300} value={r.contenu} onChange={(e) => set(i, "contenu", e.target.value)} />
          <div className="flex gap-3">
            <input aria-label={`Prix de la formule ${i + 1} en euros`} placeholder="Prix en €" inputMode="decimal" className="fm-field" value={r.prix} onChange={(e) => set(i, "prix", e.target.value)} />
            <input aria-label={`Durée de la formule ${i + 1} en minutes`} placeholder="Durée en min" inputMode="numeric" className="fm-field" value={r.duree} onChange={(e) => set(i, "duree", e.target.value)} />
          </div>
          {readFormulaRow(r).problemes.map((p) => (
            <p key={p} className="text-sm" style={{ color: "var(--fm-danger)" }}>
              {p}
            </p>
          ))}
        </div>
      ))}
      {rows.length < 3 ? (
        <button type="button" className="fm-link min-h-12 text-[15px] font-semibold underline" onClick={() => setRows((rs) => [...rs, { nom: "", contenu: "", prix: "", duree: "" }])}>
          Ajouter une formule
        </button>
      ) : null}
      <button type="button" className="fm-btn fm-btn-sec disabled:opacity-50" disabled={pending || !ready} onClick={() => start(async () => {
        const { ok } = await saveAnswerAction("formules", ready)
        if (ok) {
          leave.markSaved(ready)
          remember()
        }
        setState(ok ? "ok" : "ko")
      })}>
        Garder mes formules
      </button>
      <SaveLine state={state} />
      <p className="fm-muted text-sm">{KEEP}</p>
    </div>
  )
}

/** Réponse à enregistrer pour une étape (statut, assurance, matériel, formules, page de réservation, premier client). */
export function AnswerForm({ stepKey, answers, prospects = false }: { stepKey: string; answers: Answers; prospects?: boolean }) {
  if (stepKey === "premiers-clients") return <FirstClient answers={answers} prospects={prospects} />
  if (stepKey === "materiel") return <TextAnswer answers={answers} answerKey="materiel" />
  if (stepKey === "chiffres") return <TextAnswer answers={answers} answerKey="objectifs" />
  if (stepKey === "formules") return <Formules answers={answers} />
  if (OPTIONS[stepKey]) return <Choice stepKey={stepKey} answers={answers} />
  return null
}
