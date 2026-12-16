"use client"

import { startTransition, useActionState, useState } from "react"
import { Loader2 } from "lucide-react"
import { campaignToItem } from "@/lib/newsletter/conseils"
import { renderTicket } from "@/lib/newsletter/template"
import {
  cancelCampaignAction,
  createCampaignAction,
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
    kind?: string
    subject?: string
    status: string
    sent: number
    failed: number
    bounced?: number
    opened: number
    unsubscribed: number
    pending: number | null
    adviceId?: string | null
  }[]
  /** L169 : conseil de la semaine (ticket du mardi). `stock` = conseils relus et pas encore envoyés. */
  advice?: {
    stock: number
    next: { id: string; titre: string } | null
    nextSend: string
    /** HTML du prochain ticket (un par partie). */
    preview?: string[]
    /** Conseils pas encore validés, à relire avant de les passer à « valide: true ». */
    toReview?: { id: string; titre: string; texte: string; flowTitre?: string; flowTexte?: string; where?: string; cta?: string }[]
  }
  /** Jour à Paris (AAAA-MM-JJ) : campagnes « en retard ». */
  today?: string
  /** L169 : campagnes saisies (les plus récentes d'abord). */
  scheduled?: { id: number; subject: string; body: string; ctaLabel: string; ctaHref: string; sendOn: string; status: string }[]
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

const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"

function CampaignForm() {
  const [state, action, pending] = useActionState(createCampaignAction, null)
  const [draft, setDraft] = useState<{ subject: string; body: string; ctaLabel: string; ctaHref: string } | null>(null)
  // Aperçu avant enregistrement : même ticket que l'e-mail réel, désinscription factice.
  const preview = draft
    ? renderTicket({ type: "campagne", item: campaignToItem(draft), subject: draft.subject, unsubscribeUrl: "#", companyName: "Votre entreprise" }).html
    : null
  return (
    <form
      action={action}
      // Envoi manuel : React ne vide pas le formulaire, la saisie reste après un refus.
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        startTransition(() => action(data))
      }}
      className="flex flex-col gap-3"
    >
      <input name="subject" required maxLength={150} placeholder="Objet de l'e-mail" className={field} aria-label="Objet" />
      <textarea name="body" required maxLength={2000} rows={5} placeholder="Texte" className={field} aria-label="Texte" />
      <div className="grid gap-3 sm:grid-cols-2">
        <input name="ctaLabel" required maxLength={60} placeholder="Texte du bouton" className={field} aria-label="Texte du bouton" />
        <input name="ctaHref" required placeholder="/admin ou https://…" className={field} aria-label="Lien du bouton" />
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Date d&apos;envoi (pas un mardi)
        <input name="sendOn" type="date" required className={field} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={(e) => {
            const f = new FormData(e.currentTarget.form!)
            setDraft({
              subject: String(f.get("subject") ?? ""),
              body: String(f.get("body") ?? ""),
              ctaLabel: String(f.get("ctaLabel") ?? ""),
              ctaHref: String(f.get("ctaHref") ?? ""),
            })
          }}
          className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-sm font-medium"
        >
          Voir l&apos;aperçu
        </button>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Planifier
        </button>
      </div>
      {preview ? <iframe title="Aperçu de la campagne" srcDoc={preview} sandbox="" className="h-[520px] w-full rounded-lg border border-border bg-white" /> : null}
      <Feedback state={state} />
    </form>
  )
}

function CancelForm({ id }: { id: number }) {
  const [state, action, pending] = useActionState(cancelCampaignAction, null)
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="text-sm text-destructive underline disabled:opacity-50">
        Annuler
      </button>
      <Feedback state={state} />
    </form>
  )
}

export function NewsletterPanel({ data: input }: { data: NewsletterPanelData }) {
  const data = {
    ...input,
    advice: input.advice ?? { stock: 0, next: null, nextSend: "mardi, 10 h" },
    scheduled: input.scheduled ?? [],
  }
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

      <div className={`${card} ${data.advice.next ? "" : "border-amber-500"}`}>
        <p className="font-semibold">Conseil de la semaine : {data.advice.nextSend}</p>
        {data.advice.next ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Prochain : « {data.advice.next.titre} » ({data.advice.next.id}) ·{" "}
            {data.advice.stock} conseil(s) relu(s) en stock
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {data.advice.stock === 0 ? "Aucun conseil relu en stock" : "Les conseils en stock sont de la même catégorie que le dernier envoyé"} : le ticket du mardi part sans conseil. Passez des entrées à « valide: true » dans lib/newsletter/packs/conseils-semaine.json.
          </p>
        )}
        {data.advice.preview?.map((html, i) => (
          <iframe key={i} title={`Aperçu du prochain ticket ${i + 1}`} srcDoc={html} sandbox="" className="mt-3 h-[520px] w-full rounded-lg border border-border bg-white" />
        ))}
        {data.advice.toReview?.length ? (
          <details className="mt-3 text-sm">
            <summary className="min-h-11 cursor-pointer content-center font-medium">{data.advice.toReview.length} conseil(s) à relire</summary>
            <ul className="flex flex-col">
              {data.advice.toReview.map((a) => (
                <li key={a.id} className="border-t border-border/60 py-2">
                  <p className="font-medium">
                    {a.id} · {a.titre}
                  </p>
                  <p className="text-muted-foreground">{a.texte}</p>
                  {a.flowTitre ? (
                    <p className="mt-1 text-muted-foreground">
                      Flow s&apos;occupe de ça : {a.flowTitre}. {a.flowTexte} Où : {a.where} · bouton « {a.cta} »
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {data.migrationApplied ? (
        <div className={card}>
          <p className="mb-2 font-semibold">Campagne</p>
          <CampaignForm />
          {data.scheduled.length ? (
            <ul className="mt-4 flex flex-col text-sm">
              {data.scheduled.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 py-2 first:border-0">
                  <span>
                    {c.sendOn.split("-").reverse().join("/")} · {c.subject} ·{" "}
                    {c.status === "scheduled" ? (data.today && c.sendOn < data.today ? "en retard" : "planifiée") : c.status === "sent" ? "envoyée" : "annulée"}
                  </span>
                  {c.status === "scheduled" ? <CancelForm id={c.id} /> : null}
                  {c.status === "scheduled" ? (
                    <details className="w-full">
                      <summary className="min-h-11 cursor-pointer content-center text-muted-foreground">Voir l&apos;e-mail</summary>
                      <iframe
                        title={`Aperçu de la campagne « ${c.subject} »`}
                        srcDoc={renderTicket({ type: "campagne", item: campaignToItem(c), subject: c.subject, unsubscribeUrl: "#", companyName: "Votre entreprise" }).html}
                        sandbox=""
                        className="h-[520px] w-full rounded-lg border border-border bg-white"
                      />
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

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
                  {weekday(j.sendDate)} {shortDate(j.sendDate)} ·{" "}
                  {j.kind === "campagne"
                    ? `Campagne : ${j.subject ?? ""}`
                    : !j.newsIds.length && j.adviceId
                      ? `Conseil ${j.adviceId}`
                      : `${j.newsIds.length} nouveauté${j.newsIds.length > 1 ? "s" : ""}${j.adviceId ? ` · Conseil ${j.adviceId}` : ""}`}
                </p>
                <p className="tabular-nums">
                  {`${j.sent} envoyés${j.failed ? ` (+${j.failed} en échec)` : ""}${j.bounced ? ` · ${j.bounced} rebond${j.bounced > 1 ? "s" : ""}` : ""} · ouverts ${j.opened || "—"} · ${j.unsubscribed} désinscription${j.unsubscribed > 1 ? "s" : ""}`}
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
                <th className="py-2 pr-3 font-medium">Rebonds</th>
                <th className="py-2 pr-3 font-medium">Ouverts</th>
                <th className="py-2 font-medium">Désinscriptions</th>
              </tr>
            </thead>
            <tbody>
              {data.journal.map((j) => (
                <tr key={j.id} className="border-t border-border/60">
                  <td className="py-2 pr-3">{j.sendDate.split("-").reverse().slice(0, 2).join("/")}</td>
                  <td className="py-2 pr-3">
                    {j.kind === "campagne" ? (j.subject ?? "Campagne") : [j.newsIds.join(", "), j.adviceId ? `Conseil ${j.adviceId}` : ""].filter(Boolean).join(" · ")}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {j.sent}
                    {j.failed ? ` (+${j.failed} en échec)` : ""}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{j.pending ?? "—"}</td>
                  <td className="py-2 pr-3 tabular-nums">{j.bounced || "—"}</td>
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
