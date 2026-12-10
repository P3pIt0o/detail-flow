"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { formatPrice } from "@/lib/format"
import {
  createManualGiftCardAction,
  disableGiftCardAction,
  resendGiftCardEmailAction,
  type GiftCardAdminRow,
} from "@/app/admin/(dashboard)/cartes-cadeaux/actions"
import type { GiftCardSettings as Settings } from "@/lib/gift-cards/logic"
import { GiftCardSettings } from "@/components/admin/settings/gift-card-settings"

function statusOf(c: GiftCardAdminRow): string {
  if (c.status === "disabled") {
    return /rembours[ée]/i.test(c.disabledReason ?? "") ? "Désactivée (remboursée)" : "Désactivée"
  }
  if (new Date(c.expiresAt).getTime() <= Date.now()) return "Expirée"
  if (c.balanceCents <= 0) return "Utilisée"
  return "Active"
}

/** Renvoi possible : carte active, non expirée, avec au moins une adresse connue. */
function canResend(c: GiftCardAdminRow): boolean {
  return c.status === "active" && new Date(c.expiresAt).getTime() > Date.now() && Boolean(c.recipientEmail || c.buyerEmail)
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString("fr-FR")
const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

export function GiftCardsManager({
  settings,
  cards,
  canEdit,
}: {
  settings: Settings
  cards: GiftCardAdminRow[]
  canEdit: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [amount, setAmount] = useState("")
  const [buyer, setBuyer] = useState("")
  const [recipient, setRecipient] = useState("")
  const [email, setEmail] = useState("")
  const [message, setMessage] = useState("")
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    setFeedback(null)
    startTransition(async () => {
      const res = await createManualGiftCardAction({
        amountCents: Math.round(Number(amount.replace(",", ".")) * 100),
        buyerName: buyer,
        recipientName: recipient,
        recipientEmail: email,
        message,
      })
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error })
        return
      }
      setFeedback({ ok: true, text: `Carte créée : ${res.code}` })
      setAmount("")
      setBuyer("")
      setRecipient("")
      setEmail("")
      setMessage("")
      router.refresh()
    })
  }

  const [resendMsg, setResendMsg] = useState<{ id: number; ok: boolean; text: string } | null>(null)
  const resend = (id: number) => {
    setResendMsg(null)
    startTransition(async () => {
      const res = await resendGiftCardEmailAction(id)
      setResendMsg(res.ok ? { id, ok: true, text: "E-mail renvoyé." } : { id, ok: false, text: res.error })
    })
  }

  const actions = (c: GiftCardAdminRow) =>
    canEdit && c.status === "active" ? (
      <span className="inline-flex flex-wrap items-center justify-end gap-3">
        {canResend(c) ? (
          <button type="button" onClick={() => resend(c.id)} disabled={pending} className="rounded-md border border-primary px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10">
            Renvoyer l&apos;e-mail
          </button>
        ) : null}
        <button type="button" onClick={() => disable(c.id)} disabled={pending} className="text-xs font-medium text-destructive hover:underline">
          Désactiver
        </button>
      </span>
    ) : null

  const resendNote = (c: GiftCardAdminRow) =>
    resendMsg && resendMsg.id === c.id ? (
      <p role={resendMsg.ok ? "status" : "alert"} className={`text-xs ${resendMsg.ok ? "text-muted-foreground" : "text-destructive"}`}>
        {resendMsg.text}
      </p>
    ) : null

  const disable = (id: number) => {
    if (!window.confirm("Désactiver cette carte ? Elle ne pourra plus être utilisée.")) return
    startTransition(async () => {
      const res = await disableGiftCardAction(id)
      if (!res.ok) setFeedback({ ok: false, text: res.error })
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <GiftCardSettings settings={settings} canEdit={canEdit} />

      {canEdit ? (
        <form onSubmit={add} className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-semibold text-card-foreground">Ajouter une carte vendue en main propre</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input className={inputCls} placeholder="Montant en € (20 à 500)" value={amount} onChange={(e) => setAmount(e.target.value)} required inputMode="decimal" aria-label="Montant en euros" />
            <input className={inputCls} placeholder="Nom de l'acheteur" value={buyer} onChange={(e) => setBuyer(e.target.value)} maxLength={120} aria-label="Nom de l'acheteur" />
            <input className={inputCls} placeholder="Nom du bénéficiaire" value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={120} aria-label="Nom du bénéficiaire" />
            <input className={inputCls} type="email" placeholder="E-mail du bénéficiaire (facultatif)" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail du bénéficiaire" />
          </div>
          <textarea className={inputCls} rows={2} placeholder="Message (facultatif)" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} />
          <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Créer la carte
          </button>
          {feedback ? (
            <p role={feedback.ok ? "status" : "alert"} className={`text-sm ${feedback.ok ? "text-primary" : "text-destructive"}`}>
              {feedback.text}
            </p>
          ) : null}
        </form>
      ) : null}

      {/* Mobile : cartes empilées. */}
      <ul className="space-y-3 sm:hidden">
        {cards.length === 0 ? (
          <li className="rounded-xl border border-border bg-card p-4 text-center text-sm text-muted-foreground">
            Aucune carte cadeau pour l&apos;instant.
          </li>
        ) : (
          cards.map((c) => (
            <li key={c.id} className="space-y-1 rounded-xl border border-border bg-card p-4 text-sm">
              <p className="font-mono text-xs">{c.code}</p>
              <p>
                {formatPrice(c.initialCents)} · solde {formatPrice(c.balanceCents)}
              </p>
              <p className="text-muted-foreground">
                {c.buyerName ?? "—"} → {c.recipientName ?? "—"} · expire le {fmt(c.expiresAt)}
              </p>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">{statusOf(c)}</span>
                {actions(c)}
              </div>
              {resendNote(c)}
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto rounded-xl border border-border bg-card sm:block">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Code</th>
              <th className="px-3 py-2">Montant</th>
              <th className="px-3 py-2">Solde</th>
              <th className="px-3 py-2">Acheteur</th>
              <th className="px-3 py-2">Bénéficiaire</th>
              <th className="px-3 py-2">Créée le</th>
              <th className="px-3 py-2">Expire le</th>
              <th className="px-3 py-2">Statut</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {cards.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">
                  Aucune carte cadeau pour l&apos;instant.
                </td>
              </tr>
            ) : (
              cards.map((c) => (
                <tr key={c.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-2 font-mono text-xs">{c.code}</td>
                  <td className="px-3 py-2">{formatPrice(c.initialCents)}</td>
                  <td className="px-3 py-2">{formatPrice(c.balanceCents)}</td>
                  <td className="px-3 py-2">{c.buyerName ?? "—"}</td>
                  <td className="px-3 py-2">{c.recipientName ?? "—"}</td>
                  <td className="px-3 py-2">{fmt(c.createdAt)}</td>
                  <td className="px-3 py-2">{fmt(c.expiresAt)}</td>
                  <td className="px-3 py-2">{statusOf(c)}</td>
                  <td className="px-3 py-2 text-right">
                    {actions(c)}
                    {resendNote(c)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
