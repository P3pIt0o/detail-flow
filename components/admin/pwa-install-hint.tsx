"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Download, PlusSquare, Share, X } from "lucide-react"
import { BRAND_ASSETS } from "@/lib/brand"
import {
  INSTALL_DISMISS_KEY,
  detectIos,
  isStandaloneDisplay,
  readFlag,
  shouldShowInstallHint,
  writeFlag,
  type InstallHintVariant,
  type InstallPlatform,
} from "@/lib/push/client"

/**
 * Installation de l'appli (un seul composant, L123) :
 * - `invite` (« Aujourd'hui ») : refermable, plus jamais montrée après refus ou installation ;
 * - `button` (« Plus ») : bouton permanent tant que l'appli n'est pas installée.
 * Android/Chrome : invite native. iPhone : 3 étapes. Sinon : menu du navigateur.
 */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

export function PwaInstallHint({ variant }: { variant: InstallHintVariant | null }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [platform, setPlatform] = useState<InstallPlatform>("menu")
  const [ready, setReady] = useState(false)
  const [standalone, setStandalone] = useState(true)
  const [dismissed, setDismissed] = useState(true)

  useEffect(() => {
    setStandalone(isStandaloneDisplay())
    setDismissed(readFlag(INSTALL_DISMISS_KEY))
    if (detectIos(window.navigator.userAgent)) {
      setPlatform("ios")
      setReady(true)
    }
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
      setPlatform("native")
      setReady(true)
    }
    const onInstalled = () => {
      writeFlag(INSTALL_DISMISS_KEY)
      setStandalone(true)
    }
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  function dismiss() {
    writeFlag(INSTALL_DISMISS_KEY)
    setDismissed(true)
  }

  async function install() {
    if (!deferred) return
    await deferred.prompt()
    await deferred.userChoice
    setDeferred(null)
    dismiss()
  }

  if (!shouldShowInstallHint({ variant, standalone, dismissed })) return null
  // L'invitation n'apparaît que si l'installation est possible (invite native ou iPhone).
  if (variant === "invite" && !ready) return null

  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BRAND_ASSETS.icon192} alt="" className="size-10 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Installer l&apos;appli</p>
        {variant === "invite" ? (
          <p className="mt-0.5 text-muted-foreground">Vos rendez-vous à portée de main, avec les notifications.</p>
        ) : null}
        {platform === "ios" ? (
          <ol className="mt-2 flex flex-col gap-1.5">
            <li className="flex items-center gap-2">
              <Share className="size-4 shrink-0 text-primary" aria-hidden="true" />
              1. Touchez « Partager » en bas de Safari
            </li>
            <li className="flex items-center gap-2">
              <PlusSquare className="size-4 shrink-0 text-primary" aria-hidden="true" />
              2. Choisissez « Sur l&apos;écran d&apos;accueil »
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              3. Touchez « Ajouter »
            </li>
          </ol>
        ) : platform === "native" ? (
          <button
            type="button"
            onClick={install}
            className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Download className="size-4" aria-hidden="true" />
            Installer l&apos;appli
          </button>
        ) : (
          <p className="mt-0.5 text-muted-foreground">Ouvrez le menu du navigateur, puis « Installer ».</p>
        )}
      </div>
      {variant === "invite" ? (
        <button
          type="button"
          onClick={dismiss}
          aria-label="Masquer"
          className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
