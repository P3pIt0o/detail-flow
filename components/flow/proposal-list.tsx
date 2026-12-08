"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { formatEuros, parseDiscountCents } from "@/lib/flow/automation/rules"
import { seasonMessage } from "@/lib/flow/automation/messages"
import { ignoreProposalAction, sendProposalAction } from "@/app/admin/(dashboard)/flow/propositions-actions"
import type { Proposal, ProposalResult, SendInput } from "@/lib/flow/proposals"
import { flowCardClass } from "./flow-ui"

export const UNDO_MS = 10_000

/**
 * « Envoyé · Annuler » : l'envoi n'est lancé qu'après 10 secondes. `flush` (on quitte l'écran) lance tout de
 * suite ce qui attend ; une application fermée net n'envoie rien, la proposition revient.
 */
export function createUndoQueue(run: (key: string) => void, delayMs = UNDO_MS) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const fire = (key: string) => {
    if (!timers.has(key)) return
    clearTimeout(timers.get(key)!)
    timers.delete(key)
    run(key)
  }
  return {
    add(key: string) {
      if (!timers.has(key)) timers.set(key, setTimeout(() => fire(key), delayMs))
    },
    cancel(key: string) {
      clearTimeout(timers.get(key))
      return timers.delete(key)
    },
    flush() {
      for (const key of [...timers.keys()]) fire(key)
    },
    pending: () => [...timers.keys()],
  }
}

/** « Tout valider » : l'offre de saison demande un choix (prestation), elle est exclue. */
export const batchKeys = (proposals: readonly Proposal[]) => proposals.filter((p) => p.kind !== "season").map((p) => p.key)

/**
 * Offre de saison : le message avec la prestation et la remise choisies, construit comme à l'envoi
 * (prénom et désinscription ajoutés pour chaque client). `null` : choix invalide.
 */
export function seasonPreview(season: NonNullable<Proposal["season"]>, serviceId: number | undefined, discount: string): string | null {
  const service = season.services.find((s) => s.id === serviceId)
  if (!service) return null
  const parsed = parseDiscountCents(discount, service.priceCents)
  if (!parsed.ok) return null
  return seasonMessage({
    name: "",
    companyName: season.companyName,
    seasonLabel: season.label,
    serviceName: service.name,
    priceCents: service.priceCents,
    discountCents: parsed.cents,
    bookingUrl: season.bookingUrl,
    unsubscribeUrl: "",
  }).text
}

/** Message entièrement effacé : rien ne part (sinon le texte d'origine partirait à sa place). */
export const canSend = (editable: Proposal["editable"], text: string) => (editable !== "text" && editable !== "intro") || text.trim().length > 0

/** Contenu d'une carte : ce qui avait été saisi revient après « Annuler » (le texte affiché est le texte envoyé). */
export function initialDraft(p: Proposal, saved: SendInput | undefined) {
  const original = p.editable === "text" || p.editable === "intro" ? (p.example ?? "") : ""
  const text = typeof saved?.text === "string" ? saved.text : original
  return {
    text,
    editing: text !== original,
    serviceId: typeof saved?.serviceId === "number" ? saved.serviceId : p.season?.services[0]?.id,
    discount: typeof saved?.discount === "string" ? saved.discount : "",
  }
}

export function ProposalList({ proposals, readOnly = false }: { proposals: Proposal[]; readOnly?: boolean }) {
  const router = useRouter()
  const [hidden, setHidden] = useState<string[]>([])
  const [waiting, setWaiting] = useState<string[]>([])
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const inputs = useRef(new Map<string, SendInput>())
  const queue = useRef<ReturnType<typeof createUndoQueue> | null>(null)

  const report = (key: string, r: ProposalResult) => {
    if (r.message) setNotice({ ok: r.ok, text: r.message })
    if (!r.ok) setHidden((h) => h.filter((k) => k !== key))
    router.refresh()
  }
  queue.current ??= createUndoQueue((key) => {
    setWaiting((w) => w.filter((k) => k !== key))
    void sendProposalAction(key, inputs.current.get(key))
      .then((r) => report(key, r))
      .catch(() => report(key, { ok: false, message: "L'envoi a échoué. Réessayez." }))
  })
  useEffect(() => () => queue.current?.flush(), [])

  const send = (keys: string[]) => {
    setNotice(null)
    setHidden((h) => [...h, ...keys])
    setWaiting((w) => [...w, ...keys])
    for (const key of keys) queue.current!.add(key)
  }
  const undo = () => {
    const cancelled = waiting.filter((key) => queue.current!.cancel(key))
    setHidden((h) => h.filter((k) => !cancelled.includes(k)))
    setWaiting([])
  }
  const ignore = (key: string) => {
    setHidden((h) => [...h, key])
    void ignoreProposalAction(key).then((r) => report(key, r))
  }

  const visible = proposals.filter((p) => !hidden.includes(p.key))
  const batch = batchKeys(visible)

  return (
    <section aria-label="Propositions" className="flex flex-col gap-3">
      {visible.length > 0 ? (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">
            {visible.length} proposition{visible.length > 1 ? "s" : ""}
          </h2>
          {!readOnly && batch.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                send(
                  batch.filter((key) => {
                    const typed = inputs.current.get(key)?.text
                    const p = visible.find((x) => x.key === key)!
                    return canSend(p.editable, typeof typed === "string" ? typed : (p.example ?? ""))
                  }),
                )
              }
              className="min-h-11 text-sm font-semibold text-primary"
            >
              Tout valider
            </button>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p role={notice.ok ? "status" : "alert"} className={notice.ok ? "text-sm text-foreground" : "text-sm font-semibold text-destructive"}>
          {notice.text}
        </p>
      ) : null}
      {visible.map((p) => (
        <ProposalCard
          key={p.key}
          proposal={p}
          saved={inputs.current.get(p.key)}
          readOnly={readOnly}
          onSend={(input) => {
            inputs.current.set(p.key, input)
            send([p.key])
          }}
          onInput={(input) => inputs.current.set(p.key, input)}
          onIgnore={() => ignore(p.key)}
        />
      ))}
      {waiting.length > 0 ? (
        <div role="status" className="sticky bottom-20 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-lg">
          <span className="text-sm font-semibold text-foreground">{waiting.length > 1 ? `${waiting.length} envois` : "Envoyé"}</span>
          <button type="button" onClick={undo} className="min-h-11 text-sm font-bold text-primary">
            Annuler
          </button>
        </div>
      ) : null}
    </section>
  )
}

const field = "mt-1 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground"

function ProposalCard({
  proposal: p,
  saved,
  readOnly,
  onSend,
  onInput,
  onIgnore,
}: {
  proposal: Proposal
  saved: SendInput | undefined
  readOnly: boolean
  onSend: (input: SendInput) => void
  /** « Tout valider » reprend ce qui a été saisi sur la carte. */
  onInput: (input: SendInput) => void
  onIgnore: () => void
}) {
  const [draft] = useState(() => initialDraft(p, saved))
  const [editing, setEditing] = useState(draft.editing)
  const [text, setText] = useState(draft.text)
  const [serviceId, setServiceId] = useState(draft.serviceId)
  const [discount, setDiscount] = useState(draft.discount)
  const input = (over: SendInput = {}): SendInput => ({ text: p.editable ? text : undefined, serviceId, discount, ...over })
  const preview = p.season ? seasonPreview(p.season, serviceId, discount) : null

  return (
    <article className={flowCardClass}>
      <h3 className="text-base font-semibold text-foreground">{p.title}</h3>
      <p className="mt-1 inline-block rounded-lg bg-primary/10 px-2 py-1 text-sm font-semibold text-primary">Pourquoi : {p.why}</p>
      {p.example || p.editable ? (
        <div className="mt-2 rounded-xl bg-background/60 p-3">
          {p.example ? <p className="whitespace-pre-line text-sm text-foreground">{p.editable === "text" || p.editable === "intro" ? text : p.example}</p> : null}
          {p.tail ? (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              <span className="block font-semibold">Ajouté automatiquement :</span>
              {p.tail}
            </p>
          ) : null}
          {editing ? (
            <label className="mt-2 block text-sm text-muted-foreground">
              {p.editable === "note"
                ? "Votre mot, ajouté au message (prix, créneaux et code restent calculés)"
                : p.editable === "intro"
                  ? "Votre première phrase (créneaux, prix et lien de réservation sont ajoutés après)"
                  : "Votre message"}
              <textarea
                className={`${field} min-h-24 py-2`}
                value={text}
                maxLength={p.editable === "note" ? 160 : 500}
                onChange={(e) => {
                  setText(e.target.value)
                  onInput(input({ text: e.target.value }))
                }}
              />
              <span className="block">Le lien pour ne plus recevoir de messages est toujours ajouté.</span>
            </label>
          ) : p.editable && !readOnly ? (
            <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-sm font-semibold text-primary">
              Modifier le message
            </button>
          ) : null}
        </div>
      ) : null}
      {p.info ? <p className="mt-2 text-sm font-semibold text-foreground">{p.info}</p> : null}
      {p.season ? (
        <div className="mt-2 flex flex-col gap-2">
          <label className="text-sm text-muted-foreground">
            Prestation
            <select className={`${field} min-h-12`} value={serviceId ?? ""} onChange={(e) => setServiceId(Number(e.target.value))}>
              {p.season.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatEuros(s.priceCents)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            Remise en euros (facultatif), à appliquer vous-même à l&apos;encaissement
            <input className={`${field} min-h-12`} inputMode="decimal" maxLength={9} placeholder="Aucune" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </label>
          {preview ? (
            <p className="whitespace-pre-line rounded-xl bg-background/60 p-3 text-sm text-foreground">{preview}</p>
          ) : (
            <p className="text-sm font-semibold text-destructive">Remise invalide : un montant en euros, inférieur au prix.</p>
          )}
          <p className="text-sm text-muted-foreground">
            {p.season.smsCount > 0 ? `Jusqu'à ${p.season.smsCount} SMS offerts utilisés, sinon par e-mail.` : "Envoyée par e-mail, aucun SMS débité."}
          </p>
        </div>
      ) : null}
      {readOnly ? null : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className={btnPrimary} disabled={!canSend(p.editable, text)} onClick={() => onSend(input())}>
            Envoyer
          </button>
          <button type="button" className={btnOutline} onClick={onIgnore}>
            {p.kind === "review" ? "Ignorer" : "Pas cette fois"}
          </button>
        </div>
      )}
    </article>
  )
}
