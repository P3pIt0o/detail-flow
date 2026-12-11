"use client"

import { useActionState } from "react"
import { Loader2 } from "lucide-react"
import {
  importNewsletterContactsAction,
  setNewsletterPausedAction,
  type NewsletterActionState,
} from "@/app/super-admin/nouveautes/actions"

export type NewsletterPanelData = {
  migrationApplied: boolean
  configReady: boolean
  missing: string[]
  problems: string[]
  paused: boolean
  pausedReason: string | null
  nextSend: string
  freshCount: number
  dailyCap: number
  stats: {
    accounts: number
    prospects: number
    swissWithoutConsent: number
    otherWithoutConsent: number
    unknownCountry: number
    unverified: number
    unsubscribed: number
    inError: number
  } | null
  journal: {
    id: number
    sendDate: string
    newsIds: string[]
    status: string
    sent: number
    failed: number
    opened: number
    unsubscribed: number
    pending: number | null
  }[]
}

const card = "rounded-xl border border-border bg-card p-5"

function Feedback({ state }: { state: NewsletterActionState }) {
  if (!state) return null
  return (
    <p role="status" className={`mt-2 text-sm ${state.ok ? "text-emerald-600" : "text-destructive"}`}>
      {state.ok ? state.message : state.error}
    </p>
  )
}

function PauseForm({ paused, canActivate }: { paused: boolean; canActivate: boolean }) {
  const [state, action, pending] = useActionState(setNewsletterPausedAction, null)
  return (
    <form action={action}>
      <input type="hidden" name="paused" value={paused ? "0" : "1"} />
      <button
        type="submit"
        disabled={pending || (paused && !canActivate)}
        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        {paused ? "Activer les envois" : "Suspendre les envois"}
      </button>
      <Feedback state={state} />
    </form>
  )
}

function ImportForm() {
  const [state, action, pending] = useActionState(importNewsletterContactsAction, null)
  return (
    <form action={action} className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Colonnes : email, prenom, entreprise, pays, source, accord (oui/non). Séparateur « ; » ou « , ».
      </p>
      <input type="file" name="file" accept=".csv,text/csv" required className="text-sm" />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-border px-5 text-sm font-medium disabled:opacity-50"
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Importer
      </button>
      <Feedback state={state} />
    </form>
  )
}

export function NewsletterPanel({ data }: { data: NewsletterPanelData }) {
  const s = data.stats
  // [libellé téléphone, libellé court ordinateur, valeur]
  const statRows: [string, string, number][] = s
    ? [
        ["Comptes", "Comptes", s.accounts],
        ["Prospects", "Prospects", s.prospects],
        ["Suisse sans accord", "Suisse sans accord", s.swissWithoutConsent],
        // Absent de l'aperçu : affiché seulement s'il y en a.
        ...(s.otherWithoutConsent
          ? [["Autre pays sans accord", "Autre pays sans accord", s.otherWithoutConsent] as [string, string, number]]
          : []),
        ["Pays inconnu", "Pays inconnu", s.unknownCountry],
        ["E-mail non vérifié", "Non vérifiés", s.unverified],
        ["Désinscrits", "Désinscrits", s.unsubscribed],
        ["En erreur", "En erreur", s.inError],
      ]
    : []
  const shortDate = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/")
  const weekday = (iso: string) => {
    const day = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`))
    return day.charAt(0).toUpperCase() + day.slice(1)
  }

  return (
    <div className="flex flex-col gap-4">
      {!data.migrationApplied ? (
        <div className={`${card} border-amber-500`}>
          <p className="font-semibold">Migration non appliquée</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Exécutez scripts/l109-newsletter-migration.sql (Preview d'abord). Rien ne part tant qu'elle manque.
          </p>
        </div>
      ) : null}

      {!data.configReady ? (
        <div className={`${card} border-amber-500`}>
          <p className="font-semibold">Envois désactivés</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.missing.length ? `Manque : ${data.missing.join(" et ")}. ` : ""}
            {data.problems.join(" ")} Ajoutez les enregistrements DNS du domaine d'envoi, puis ces variables.
          </p>
        </div>
      ) : null}

      {data.migrationApplied ? (
        <div className={`${card} ${data.paused ? "border-amber-500" : ""} flex flex-wrap items-center justify-between gap-3`}>
          <div>
            <p className="font-semibold">{data.paused ? "Envois suspendus" : "Envois actifs"}</p>
            {data.paused && data.pausedReason ? <p className="text-sm text-muted-foreground">{data.pausedReason}</p> : null}
          </div>
          <PauseForm paused={data.paused} canActivate={data.configReady} />
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={card}>
          <p className="font-semibold">Prochain envoi : {data.nextSend}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.freshCount} nouveauté(s) prête(s) · palier : {data.dailyCap} destinataires
          </p>
        </div>
        <div className={card}>
          <p className="mb-2 font-semibold">Importer des prospects (CSV)</p>
          {data.migrationApplied ? <ImportForm /> : <p className="text-sm text-muted-foreground">Disponible après la migration.</p>}
        </div>
      </div>

      {s ? (
        <div className={`${card} overflow-x-auto`}>
          <p className="mb-2 font-semibold">Destinataires</p>
          <table className="w-full text-sm md:hidden" data-view="stats-mobile">
            <tbody>
              {statRows.map(([label, , value]) => (
                <tr key={label} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-4">{label}</td>
                  <td className="py-2 text-right tabular-nums">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="hidden w-full text-sm md:table" data-view="stats-desktop">
            <thead>
              <tr className="border-b border-border/60 text-left text-muted-foreground">
                {statRows.map(([, label]) => (
                  <th key={label} className="py-2 pr-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {statRows.map(([, label, value]) => (
                  <td key={label} className="py-2 pr-3 tabular-nums">
                    {value}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}

      <div className={`${card} overflow-x-auto`}>
        <p className="mb-2 font-semibold">Journal</p>
        {data.journal.length ? (
          <ul className="flex flex-col text-sm md:hidden" data-view="journal-mobile">
            {data.journal.map((j) => (
              <li key={j.id} className="border-t border-border/60 py-2 text-muted-foreground first:border-0">
                <p>
                  {weekday(j.sendDate)} {shortDate(j.sendDate)} · {j.newsIds.length} nouveauté{j.newsIds.length > 1 ? "s" : ""}
                </p>
                <p className="tabular-nums">
                  {`${j.sent} envoyés${j.failed ? ` (+${j.failed} en échec)` : ""} · ouverts ${j.opened || "—"} · ${j.unsubscribed} désinscription${j.unsubscribed > 1 ? "s" : ""}`}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {data.journal.length ? (
          <table className="hidden w-full text-sm md:table" data-view="journal-desktop">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Nouveautés</th>
                <th className="py-2 pr-3 font-medium">Envoyés</th>
                <th className="py-2 pr-3 font-medium">En attente</th>
                <th className="py-2 pr-3 font-medium">Ouverts</th>
                <th className="py-2 font-medium">Désinscriptions</th>
              </tr>
            </thead>
            <tbody>
              {data.journal.map((j) => (
                <tr key={j.id} className="border-t border-border/60">
                  <td className="py-2 pr-3">{j.sendDate.split("-").reverse().slice(0, 2).join("/")}</td>
                  <td className="py-2 pr-3">{j.newsIds.join(", ")}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {j.sent}
                    {j.failed ? ` (+${j.failed} en échec)` : ""}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{j.pending ?? "—"}</td>
                  <td className="py-2 pr-3 tabular-nums">{j.opened ? j.opened : "—"}</td>
                  <td className="py-2 tabular-nums">{j.unsubscribed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">Aucun envoi pour le moment.</p>
        )}
      </div>
    </div>
  )
}
