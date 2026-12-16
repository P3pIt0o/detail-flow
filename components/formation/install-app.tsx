"use client"

import { useEffect, useState } from "react"
import { detectIos, isStandaloneDisplay, readFlag, writeFlag, type InstallPlatform } from "@/lib/push/client"

/** Clé propre à la formation : ne touche pas à celle de l'appli admin (`df_pwa_hint_dismissed`). */
export const FORMATION_INSTALL_KEY = "df_formation_install_dismissed"

/** Décision pure : rien si déjà installée ou refusée ; sinon le mode d'installation à montrer. */
export function installMode(o: { standalone: boolean; dismissed: boolean; ios: boolean; hasPrompt: boolean; chromium?: boolean }): InstallPlatform | null {
  if (o.standalone || o.dismissed) return null
  if (o.ios) return "ios"
  if (o.hasPrompt) return "native"
  // Le menu « Installer » n'existe que sur Chromium ; ailleurs on ne promet rien.
  return o.chromium ? "menu" : null
}

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

export function InstallFormationApp() {
  const [deferred, setDeferred] = useState<PromptEvent | null>(null)
  const [state, setState] = useState({ standalone: true, dismissed: true, ios: false, chromium: false })

  useEffect(() => {
    setState({ standalone: isStandaloneDisplay(), dismissed: readFlag(FORMATION_INSTALL_KEY), ios: detectIos(window.navigator.userAgent), chromium: /Chrome|Chromium|Edg\//.test(window.navigator.userAgent) })
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as PromptEvent)
    }
    const onInstalled = () => {
      writeFlag(FORMATION_INSTALL_KEY)
      setState((s) => ({ ...s, standalone: true }))
    }
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  const mode = installMode({ ...state, hasPrompt: !!deferred })
  if (!mode) return null

  async function install() {
    if (!deferred) return
    await deferred.prompt()
    await deferred.userChoice
    setDeferred(null)
  }

  return (
    <div className="fm-card p-3 text-[16px]">
      {mode === "native" ? (
        <button type="button" onClick={install} className="fm-btn w-full">Installer l&apos;appli Formation</button>
      ) : mode === "ios" ? (
        <>
          <p className="font-semibold">Installer l&apos;appli Formation</p>
          <ol className="fm-muted mt-1 list-decimal pl-5">
            <li>Touche « Partager » en bas de Safari</li>
            <li>Choisis « Sur l&apos;écran d&apos;accueil »</li>
            <li>Touche « Ajouter »</li>
          </ol>
        </>
      ) : (
        <>
          <p className="font-semibold">Installer l&apos;appli Formation</p>
          <p className="fm-muted mt-1">Ouvre le menu du navigateur, puis « Installer ».</p>
        </>
      )}
    </div>
  )
}
