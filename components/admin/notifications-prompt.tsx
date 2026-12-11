"use client"

import { useEffect, useState } from "react"
import { Bell } from "lucide-react"
import { subscribeDeviceAction } from "@/app/admin/(dashboard)/parametres/push-actions"
import {
  PUSH_PROMPT_DISMISS_KEY,
  isPushSupported,
  isStandaloneDisplay,
  readFlag,
  registerAdminServiceWorker,
  shouldOfferNotifications,
  subscribeThisDevice,
  writeFlag,
} from "@/lib/push/client"

/**
 * L123 — enregistre le service worker de l'admin (page hors connexion) et,
 * seulement dans l'appli installée sur « Aujourd'hui », propose d'activer les
 * notifications. Jamais de demande automatique du navigateur : l'autorisation
 * n'est demandée qu'au clic. « Plus tard » la retire définitivement.
 */
export function NotificationsPrompt({
  onToday,
  publicKey,
  canSubscribe,
}: {
  onToday: boolean
  publicKey: string | null
  canSubscribe: boolean
}) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    void registerAdminServiceWorker()
  }, [])

  useEffect(() => {
    const supported = isPushSupported()
    setVisible(
      shouldOfferNotifications({
        onToday,
        standalone: isStandaloneDisplay(),
        supported,
        permission: supported ? Notification.permission : "unsupported",
        dismissed: readFlag(PUSH_PROMPT_DISMISS_KEY),
        hasKey: Boolean(publicKey),
        canSubscribe,
      }),
    )
  }, [onToday, publicKey, canSubscribe])

  function later() {
    writeFlag(PUSH_PROMPT_DISMISS_KEY)
    setVisible(false)
  }

  async function activate() {
    if (!publicKey) return
    setBusy(true)
    setMessage(null)
    try {
      const subscription = await subscribeThisDevice(publicKey)
      if (!subscription) {
        setMessage("Les notifications sont bloquées. Autorisez-les dans les réglages du téléphone.")
        return
      }
      const res = await subscribeDeviceAction({ subscription })
      if (!res.ok) {
        setMessage(res.error)
        return
      }
      writeFlag(PUSH_PROMPT_DISMISS_KEY)
      setVisible(false)
    } catch {
      setMessage("Activation impossible pour le moment. Réessayez depuis Paramètres › Rappels & avis.")
    } finally {
      setBusy(false)
    }
  }

  if (!visible) return null

  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground">
      <div className="mt-0.5 shrink-0 rounded-md bg-primary/10 p-1.5 text-primary">
        <Bell className="size-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Recevoir les notifications</p>
        <p className="mt-0.5 text-muted-foreground">
          Soyez prévenu d&apos;une réservation, d&apos;une annulation, d&apos;une demande ou d&apos;un paiement.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={activate}
            disabled={busy}
            className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            Activer les notifications
          </button>
          <button type="button" onClick={later} className="text-sm text-muted-foreground hover:text-foreground">
            Plus tard
          </button>
        </div>
        {message ? <p className="mt-2 text-sm text-destructive">{message}</p> : null}
      </div>
    </div>
  )
}
