"use client"

import { useActionState, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  grantPartnerAccessAction,
  revokePartnerAccessAction,
  type ShopActionState,
} from "@/app/super-admin/boutique/actions"
import type { PartnerAccessRow } from "@/lib/shop/partner"
import type { AdminPartner } from "@/lib/shop/store"

/** L172 — accès à detailflow.fr/partenaire, partenaire par partenaire. */
export function PartnerAccessSection({ partners, accesses }: { partners: AdminPartner[]; accesses: PartnerAccessRow[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
      {partners.map((p) => (
        <PartnerAccessItem key={p.id} partner={p} accesses={accesses.filter((a) => a.partnerId === p.id)} />
      ))}
    </ul>
  )
}

function Feedback({ state }: { state: ShopActionState | null }) {
  if (!state) return null
  return state.ok ? (
    <p role="status" className="text-sm text-emerald-500">
      {state.message}
    </p>
  ) : (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  )
}

function PartnerAccessItem({ partner, accesses }: { partner: AdminPartner; accesses: PartnerAccessRow[] }) {
  const [state, action, sending] = useActionState(grantPartnerAccessAction, null)
  const [revoked, setRevoked] = useState<ShopActionState | null>(null)
  const [pending, start] = useTransition()

  return (
    <li className="flex flex-col gap-3 p-4">
      <h3 className="text-base font-semibold text-foreground">{partner.name}</h3>
      {accesses.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun accès pour l&apos;instant.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {accesses.map((a) => (
            <li key={a.userId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="break-all text-foreground">
                {a.name} · {a.email}
              </span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(`Retirer l'accès de ${a.email} ?`)) return
                  start(async () => setRevoked(await revokePartnerAccessAction(partner.id, a.userId)))
                }}
              >
                Retirer l&apos;accès
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <input type="hidden" name="partnerId" value={partner.id} />
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={`access-email-${partner.id}`}>E-mail</Label>
          <Input id={`access-email-${partner.id}`} name="email" type="email" required maxLength={254} className="min-h-11" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`access-name-${partner.id}`}>Prénom</Label>
          <Input id={`access-name-${partner.id}`} name="firstName" required maxLength={60} className="min-h-11" />
        </div>
        <Button type="submit" className="min-h-11" disabled={sending}>
          Donner un accès
        </Button>
      </form>
      <Feedback state={state} />
      <Feedback state={revoked} />
    </li>
  )
}
