"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { formatPrice } from "@/lib/format"
import { saveGiftCardSettingsAction } from "@/app/admin/(dashboard)/cartes-cadeaux/actions"
import type { GiftCardSettings as Settings } from "@/lib/gift-cards/logic"

export function GiftCardSettings({ settings, canEdit }: { settings: Settings; canEdit: boolean }) {
  const [enabled, setEnabled] = useState(settings.enabled)
  const [allowCustom, setAllowCustom] = useState(settings.allowCustom)
  const [amounts, setAmounts] = useState(settings.fixedAmountsCents.map((c) => String(c / 100)).join(", "))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const save = () => {
    setMsg(null)
    const fixed = amounts
      .split(/[;,\s]+/)
      .filter(Boolean)
      .map((v) => Math.round(Number(v.replace(",", ".")) * 100))
    startTransition(async () => {
      const res = await saveGiftCardSettingsAction({ enabled, fixedAmountsCents: fixed, allowCustom })
      setMsg(res.ok ? { ok: true, text: "Réglages enregistrés." } : { ok: false, text: res.error })
    })
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-card-foreground">Réglages</h2>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={!canEdit} />
        Vendre des cartes cadeaux sur ma page publique
      </label>
      <div>
        <label htmlFor="gc-amounts" className="text-sm text-muted-foreground">
          Montants proposés en euros, séparés par des virgules (20 à 500 €)
        </label>
        <input
          id="gc-amounts"
          value={amounts}
          onChange={(e) => setAmounts(e.target.value)}
          disabled={!canEdit}
          className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
          placeholder="50, 100, 150"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Actuellement : {settings.fixedAmountsCents.map(formatPrice).join(" · ") || "aucun"}
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={allowCustom} onChange={(e) => setAllowCustom(e.target.checked)} disabled={!canEdit} />
        Autoriser un montant libre (20 à 500 €)
      </label>
      <p className="text-xs text-muted-foreground">
        Le paiement passe par votre compte Stripe (paiements en ligne activés). Aucune commission DetailFlow n&apos;est prélevée sur la vente des cartes cadeaux. Sans paiements en ligne, ni vente ni ajout manuel de carte.
      </p>
      {canEdit ? (
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Enregistrer
        </button>
      ) : (
        <p className="text-xs text-muted-foreground">Seuls le propriétaire et les administrateurs peuvent modifier ces réglages.</p>
      )}
      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-primary" : "text-destructive"}`}>
          {msg.text}
        </p>
      ) : null}
    </div>
  )
}
