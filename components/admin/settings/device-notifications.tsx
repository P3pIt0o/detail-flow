"use client"

import { useEffect, useState, useTransition } from "react"
import { Smartphone } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  getDeviceStateAction,
  subscribeDeviceAction,
  unsubscribeDeviceAction,
  updateDeviceTypesAction,
} from "@/app/admin/(dashboard)/parametres/push-actions"
import { currentSubscription, isPushSupported, subscribeThisDevice } from "@/lib/push/client"
import { PUSH_EVENT_LABELS, PUSH_EVENT_TYPES, type PushEventType } from "@/lib/push/types"

/**
 * L123 — « Mes notifications » : réglage des 4 types sur CET appareil.
 * Tous activés au départ. Disponible pour tous les forfaits.
 */
type State =
  | { kind: "loading" }
  | { kind: "unsupported" }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on"; endpoint: string; disabled: PushEventType[] }

export function DeviceNotifications({ publicKey, canSubscribe }: { publicKey: string | null; canSubscribe: boolean }) {
  const [state, setState] = useState<State>({ kind: "loading" })
  const [message, setMessage] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!isPushSupported()) return setState({ kind: "unsupported" })
      if (Notification.permission === "denied") return setState({ kind: "denied" })
      const sub = await currentSubscription().catch(() => null)
      if (!sub) return !cancelled && setState({ kind: "off" })
      const res = await getDeviceStateAction({ endpoint: sub.endpoint })
      if (cancelled) return
      setState(res.ok && res.subscribed ? { kind: "on", endpoint: sub.endpoint, disabled: res.disabledTypes } : { kind: "off" })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  function activate() {
    if (!publicKey) return
    setMessage(null)
    startTransition(async () => {
      try {
        const subscription = await subscribeThisDevice(publicKey)
        if (!subscription?.endpoint) {
          setState(Notification.permission === "denied" ? { kind: "denied" } : { kind: "off" })
          return
        }
        const res = await subscribeDeviceAction({ subscription })
        if (!res.ok) return setMessage(res.error)
        setState({ kind: "on", endpoint: subscription.endpoint, disabled: res.disabledTypes })
      } catch {
        setMessage("Activation impossible pour le moment.")
      }
    })
  }

  function toggle(type: PushEventType, on: boolean) {
    if (state.kind !== "on") return
    const previous = state.disabled
    const disabled = on ? previous.filter((t) => t !== type) : [...previous, type]
    setState({ ...state, disabled })
    setMessage(null)
    startTransition(async () => {
      const res = await updateDeviceTypesAction({ endpoint: state.endpoint, disabledTypes: disabled })
      if (!res.ok) {
        setState({ ...state, disabled: previous })
        setMessage(res.error)
      }
    })
  }

  function deactivate() {
    if (state.kind !== "on") return
    setMessage(null)
    startTransition(async () => {
      await unsubscribeDeviceAction({ endpoint: state.endpoint })
      const sub = await currentSubscription().catch(() => null)
      await sub?.unsubscribe().catch(() => false)
      setState({ kind: "off" })
    })
  }

  let body: React.ReactNode
  if (!publicKey) {
    body = <p className="text-sm text-muted-foreground">Les notifications ne sont pas encore disponibles.</p>
  } else if (!canSubscribe) {
    body = <p className="text-sm text-muted-foreground">Réservé aux membres de l&apos;entreprise.</p>
  } else if (state.kind === "loading") {
    body = <p className="text-sm text-muted-foreground">Chargement…</p>
  } else if (state.kind === "unsupported") {
    body = (
      <p className="text-sm text-muted-foreground">
        Ce navigateur ne reçoit pas les notifications. Sur iPhone, installez d&apos;abord l&apos;appli (bouton
        « Installer l&apos;appli » dans « Plus »), puis ouvrez-la.
      </p>
    )
  } else if (state.kind === "denied") {
    body = (
      <p className="text-sm text-muted-foreground">
        Les notifications sont bloquées sur cet appareil. Autorisez-les pour DetailFlow dans les réglages du téléphone
        ou du navigateur, puis revenez ici.
      </p>
    )
  } else if (state.kind === "off") {
    body = (
      <Button type="button" onClick={activate} disabled={pending}>
        Activer sur cet appareil
      </Button>
    )
  } else {
    body = (
      <div className="space-y-1">
        {PUSH_EVENT_TYPES.map((type) => (
          <div key={type} className="flex items-center justify-between gap-4 border-t border-border py-3">
            <Label htmlFor={`push-${type}`} className="text-sm font-medium">
              {PUSH_EVENT_LABELS[type]}
            </Label>
            <Switch
              id={`push-${type}`}
              checked={!state.disabled.includes(type)}
              disabled={pending}
              onCheckedChange={(v) => toggle(type, v)}
            />
          </div>
        ))}
        <button
          type="button"
          onClick={deactivate}
          disabled={pending}
          className="pt-2 text-sm text-muted-foreground hover:text-foreground"
        >
          Désactiver sur cet appareil
        </button>
      </div>
    )
  }

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Smartphone className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-foreground">Mes notifications</h2>
          <p className="text-sm text-muted-foreground">Sur cet appareil</p>
        </div>
      </div>
      {body}
      {message ? <p className="text-sm text-destructive">{message}</p> : null}
    </Card>
  )
}
