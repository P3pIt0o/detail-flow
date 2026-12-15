"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { firstClientAction, saveAnswerAction } from "@/app/marketing/formation/actions"
import { formatEuroCents } from "@/lib/formation/calculators"
import { FIRST_CLIENT, MAX_COMPANIES, MAX_COMPANY_NAME, bestSubject, capReplies, companiesOfSubject, companyLines } from "@/lib/formation/first-client"
import type { Answers, Outreach } from "@/lib/formation/types"
import { Celebration } from "./celebration"
import { useSaveOnLeave } from "./save-on-leave"

const KO = "Impossible de garder cette réponse pour le moment."

function Status({ ok, children }: { ok: boolean; children: string }) {
  return (
    <p role="status" className="min-h-5 text-sm" style={{ color: ok ? "var(--fm-ok)" : "var(--fm-danger)" }}>
      {children}
    </p>
  )
}

function Campaign({ answers, prospects }: { answers: Answers; prospects: boolean }) {
  const saved = answers.campagne
  const [text, setText] = useState(saved?.entreprises.join("\n") ?? "")
  const [replies, setReplies] = useState<number[]>(saved?.reponses ?? [0, 0, 0])
  const [touched, setTouched] = useState(false)
  const [state, setState] = useState<"idle" | "ok" | "ko">("idle")
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()
  const companies = companyLines(text)
  const problem =
    companies.length > MAX_COMPANIES
      ? `${MAX_COMPANIES} entreprises au plus : retires-en ${companies.length - MAX_COMPANIES}.`
      : companies.some((c) => c.includes("@"))
        ? "Écris seulement le nom de l'entreprise, sans adresse e-mail."
        : companies.some((c) => c.length > MAX_COMPANY_NAME)
          ? `${MAX_COMPANY_NAME} caractères au plus par nom.`
          : null
  const counted = capReplies(companies.length, replies)
  const payload = problem ? null : { entreprises: companies, reponses: counted }
  const leave = useSaveOnLeave("campagne", touched ? payload : null)
  const best = bestSubject(counted)
  const { email } = FIRST_CLIENT
  return (
    <div className="fm-card flex flex-col gap-4 p-4" onBlur={leave.onBlur} onChange={() => { setTouched(true); setState("idle") }}>
      <h3 className="text-lg font-bold">Ta première campagne</h3>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Tes {MAX_COMPANIES} entreprises autour de toi, une par ligne
        <textarea className="fm-field py-3 font-normal" rows={6} value={text} placeholder={"Garage …\nLoueur …"} onChange={(e) => setText(e.target.value)} />
        <span className="fm-muted text-sm font-normal">{companies.length} sur {MAX_COMPANIES}. Noms seulement, jamais d&apos;adresse e-mail.</span>
        <span className="fm-muted text-sm font-normal">Après ton premier envoi, ne change plus l&apos;ordre de la liste : chaque objet suit la place de l&apos;entreprise. Ajoute les nouvelles à la fin.</span>
      </label>
      {problem ? <p role="alert" className="text-sm" style={{ color: "var(--fm-danger)" }}>{problem}</p> : null}
      {prospects ? (
        <Link href="/admin/flow/prospects" className="fm-link inline-flex min-h-12 items-center text-[15px] font-semibold underline" style={{ color: "var(--fm-blue)" }}>
          Trouver des prospects autour de toi
        </Link>
      ) : null}
      <div>
        <p className="text-[15px] font-semibold">3 objets, un par tiers de ta liste</p>
        <ul className="mt-1 divide-y fm-line">
          {email.objets.map((objet, i) => (
            <li key={objet} className="py-3">
              <p className="text-[16px] font-semibold">« {objet} »</p>
              <p className="fm-muted text-sm">{companiesOfSubject(companies, i).join(", ") || "Aucune entreprise pour cet objet."}</p>
              <label className="mt-2 flex items-center justify-between gap-3 text-[15px]">
                Réponses reçues
                <select
                  className="fm-field !w-24"
                  aria-label={`Réponses reçues pour l'objet ${i + 1}`}
                  value={counted[i]}
                  onChange={(e) => setReplies((r) => r.map((n, j) => (j === i ? Number(e.target.value) : n)))}
                >
                  {Array.from({ length: companiesOfSubject(companies.slice(0, MAX_COMPANIES), i).length + 1 }, (_, n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="text-[15px] font-semibold">Ton message</p>
        <p className="fm-muted mt-1 whitespace-pre-line text-[15px]">{email.message}</p>
        <button
          type="button"
          className="fm-btn fm-btn-sec mt-2 w-full"
          onClick={() => navigator.clipboard.writeText(email.message).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? "Message copié" : "Copier le message"}
        </button>
      </div>
      <ul className="flex flex-col gap-1 text-[16px]">
        {email.rythme.map((r) => (
          <li key={r.jour}><strong>{r.jour}</strong> · {r.action}</li>
        ))}
      </ul>
      <p className="text-[16px]"><strong>À éviter en objet :</strong> {email.eviter}</p>
      <p className="fm-muted text-sm">
        {email.regle}{" "}
        <a href={email.source.url} target="_blank" rel="noopener noreferrer" className="fm-link inline-flex min-h-12 items-center underline" style={{ color: "var(--fm-blue)" }}>{email.source.label}</a>
      </p>
      {best !== null ? (
        <p className="text-[16px]">Flow · garde « {email.objets[best]} » : c&apos;est l&apos;objet qui a le plus de réponses.</p>
      ) : null}
      <button
        type="button"
        className="fm-btn fm-btn-sec disabled:opacity-50"
        disabled={pending || !touched || !payload}
        onClick={() => start(async () => {
          const { ok } = await saveAnswerAction("campagne", payload)
          if (ok) leave.markSaved(payload)
          setState(ok ? "ok" : "ko")
        })}
      >
        Garder ma campagne
      </button>
      <Status ok={state !== "ko"}>{state === "ok" ? "C'est gardé sur ton compte." : state === "ko" ? KO : ""}</Status>
    </div>
  )
}

function InPerson() {
  const p = FIRST_CLIENT.personne
  return (
    <div className="fm-card flex flex-col gap-3 p-4 text-[16px]">
      <h3 className="text-lg font-bold">Ta tournée de 5 adresses</h3>
      <p>{p.tournee}</p>
      <p><strong>Ta phrase d&apos;ouverture :</strong> {p.phrase}</p>
      <div>
        <p className="font-semibold">La fiche à laisser</p>
        <ul className="list-disc pl-5">
          {p.fiche.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Phone() {
  const t = FIRST_CLIENT.telephone
  return (
    <div className="fm-card flex flex-col gap-3 p-4 text-[16px]">
      <h3 className="text-lg font-bold">Ton appel en 4 phrases</h3>
      <p className="fm-muted text-sm">{t.regle}</p>
      <ol className="list-decimal pl-5">
        {t.script.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ol>
      <p className="font-semibold">Si on t&apos;objecte…</p>
      <dl className="flex flex-col gap-2">
        {t.objections.map((o) => (
          <div key={o.q}>
            <dt className="font-semibold">{o.q}</dt>
            <dd>{o.r}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Récapitulatif facultatif : une des formules gardées par le detailer, reprise telle quelle. */
function Recap({ answers }: { answers: Answers }) {
  const formulas = answers.formules ?? []
  const [picked, setPicked] = useState("")
  const formula = picked === "" ? null : formulas[Number(picked)]
  if (formulas.length === 0) return null
  return (
    <div className="fm-card mt-4 p-4 text-left">
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Ta prestation (facultatif)
        <select className="fm-field font-normal" value={picked} onChange={(e) => setPicked(e.target.value)}>
          <option value="">Choisis ta formule</option>
          {formulas.map((f, i) => (
            <option key={i} value={i}>{f.nom}</option>
          ))}
        </select>
      </label>
      {formula ? (
        <p className="mt-2 text-[16px]"><strong>{formula.nom}</strong> · {formula.dureeMin} min · {formatEuroCents(formula.prixCents)}</p>
      ) : null}
    </div>
  )
}

/** L179 — « Trouver ton premier client » : s'adapte à la façon de démarcher choisie. */
export function FirstClient({ answers, prospects }: { answers: Answers; prospects: boolean }) {
  const [way, setWay] = useState<Outreach | null>(answers.demarchage ?? null)
  const [won, setWon] = useState(answers["premier-client"] === "oui")
  const [fete, setFete] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pending, start] = useTransition()
  const answer = (oui: boolean) =>
    start(async () => {
      const res = await firstClientAction(oui)
      setFailed(!res.ok)
      if (!res.ok) return
      setWon(oui)
      if (res.fete) setFete(true)
    })
  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-2 text-[15px] font-semibold">Comment tu préfères aller chercher tes clients ?</legend>
        <div className="flex flex-col gap-2">
          {FIRST_CLIENT.facons.map((f) => (
            <label key={f.id} className="fm-card flex min-h-12 cursor-pointer items-center gap-3 px-4 text-[16px]" style={way === f.id ? { borderColor: "var(--fm-blue)" } : undefined}>
              <input
                type="radio"
                name="demarchage"
                checked={way === f.id}
                onChange={() => {
                  setWay(f.id as Outreach)
                  start(async () => setFailed(!(await saveAnswerAction("demarchage", f.id)).ok))
                }}
              />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>
      {way === "email" ? <Campaign answers={answers} prospects={prospects} /> : null}
      {way === "personne" ? <InPerson /> : null}
      {way === "telephone" ? <Phone /> : null}
      {won ? (
        <div className="fm-card flex items-center justify-between gap-3 px-4 py-2">
          <p className="font-semibold" style={{ color: "var(--fm-ok)" }}>Premier client : réservé ✓</p>
          <button type="button" className="fm-link fm-muted min-h-12 text-sm underline" disabled={pending} onClick={() => answer(false)}>Annuler</button>
        </div>
      ) : (
        <button type="button" className="fm-btn disabled:opacity-50" disabled={pending} onClick={() => answer(true)}>
          J&apos;ai mon premier client
        </button>
      )}
      <Status ok={false}>{failed ? KO : ""}</Status>
      <p className="fm-muted text-sm">Tes réponses sont gardées sur ton compte. DetailFlow n&apos;envoie rien à ta place.</p>
      {fete ? (
        <Celebration titre="Ton premier client" onClose={() => setFete(false)}>
          <Recap answers={answers} />
          <p className="mt-3 text-[16px]">Flow · la ligne « Premier client » de ton dossier passe à « Réservé ».</p>
        </Celebration>
      ) : null}
    </div>
  )
}
