"use client"

import { useState } from "react"
import { Send } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"

/**
 * L105 — « Envoyer ma tournée à un proche » : partage natif du téléphone, sans lien public.
 * Texte préparé côté serveur (heures, prénoms, véhicules, villes) ; adresses complètes
 * seulement sur demande explicite. Sans partage natif : copie dans le presse-papiers.
 */
export function ShareTour({ text, fullText }: { text: string; fullText: string }) {
  const [status, setStatus] = useState<string | null>(null)

  async function share(value: string) {
    setStatus(null)
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ text: value })
        return
      }
      await navigator.clipboard.writeText(value)
      setStatus("Tournée copiée : collez-la dans votre message.")
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return
      setStatus("Partage impossible sur cet appareil.")
    }
  }

  return (
    <section aria-labelledby="share-tour-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="share-tour-title" className="text-base font-semibold text-foreground">
        Tournée du jour
      </h2>
      <p className="text-sm text-muted-foreground">Pour qu&apos;un proche sache où vous êtes. Heures, prénoms, véhicules et villes.</p>
      <button type="button" onClick={() => share(text)} className={`${btnPrimary} mt-3 w-full`}>
        <Send className="size-5" aria-hidden="true" />
        Envoyer ma tournée à un proche
      </button>
      <button type="button" onClick={() => share(fullText)} className={`${btnOutline} mt-2 w-full`}>
        Ajouter les adresses complètes
      </button>
      {status ? (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {status}
        </p>
      ) : null}
    </section>
  )
}
