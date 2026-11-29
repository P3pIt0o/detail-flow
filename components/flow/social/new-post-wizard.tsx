"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { upload } from "@vercel/blob/client"
import { cancelSocialPostAction, createSocialPostAction } from "@/app/admin/(dashboard)/flow/instagram/actions"
import { SOCIAL_FORMATS, type SocialFormat } from "@/lib/flow/social/config"
import { mediaPrefix } from "@/lib/flow/social/media-path"
import { failureMessage } from "@/lib/flow/social/messages"

type Slot = "before" | "after"
type Picked = { file: File; url: string }
type Done = { postId: number; status: "scheduled" | "published" | "failed"; errorCode?: string | null }

const LABELS: Record<Slot, string> = { before: "Avant", after: "Après" }

/** Recadre au centre et exporte en JPEG au format choisi (1080×1080 ou 1080×1350). */
async function toJpeg(file: File, format: SocialFormat): Promise<Blob> {
  const { width, height } = SOCIAL_FORMATS[format]
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("canvas")
  const scale = Math.max(width / bitmap.width, height / bitmap.height)
  const w = bitmap.width * scale
  const h = bitmap.height * scale
  ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("jpeg"))), "image/jpeg", 0.9),
  )
}

/**
 * L127 — « Nouvelle publication » : une question par écran, gros boutons en bas.
 * Écran 1 : les photos · Écran 2 : aperçu + légende · Écran 3 : retour immédiat.
 * Avec « Publier sans me demander » : écran 2 sauté, publication au créneau du soir.
 */
export function NewPostWizard({
  companyId,
  suggestedCaption,
  eveningLabel,
  autoPublish,
  bookingId,
  backHref,
}: {
  companyId: number
  suggestedCaption: string
  eveningLabel: string
  autoPublish: boolean
  bookingId: number | null
  backHref: string
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [photos, setPhotos] = useState<Partial<Record<Slot, Picked>>>({})
  const [format, setFormat] = useState<SocialFormat>("portrait")
  const [caption, setCaption] = useState(suggestedCaption)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const inputs = { before: useRef<HTMLInputElement>(null), after: useRef<HTMLInputElement>(null) }

  useEffect(
    () => () => {
      for (const p of Object.values(photos)) if (p) URL.revokeObjectURL(p.url)
    },
    [photos],
  )

  const chosen = (["before", "after"] as Slot[]).filter((s) => photos[s])

  function pick(slot: Slot, file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) return setError("Choisissez une photo.")
    setError(null)
    setPhotos((prev) => ({ ...prev, [slot]: { file, url: URL.createObjectURL(file) } }))
  }

  async function send(when: "now" | "evening", fmt: SocialFormat, text: string) {
    setBusy(true)
    setError(null)
    try {
      const paths: string[] = []
      for (const slot of chosen) {
        let jpeg: Blob
        try {
          jpeg = await toJpeg(photos[slot]!.file, fmt)
        } catch {
          throw new Error("Photo illisible. Choisissez une photo JPEG ou PNG.")
        }
        const sent = await upload(`${mediaPrefix(companyId)}${Date.now()}-${slot}.jpg`, jpeg, {
          access: "private",
          handleUploadUrl: "/api/flow/social/upload",
          contentType: "image/jpeg",
        })
        paths.push(sent.pathname)
      }
      const res = await createSocialPostAction({ mediaPaths: paths, format: fmt, caption: text, when, bookingId })
      if (!res.ok) throw new Error(res.error)
      setDone({ postId: res.postId, status: res.status, errorCode: res.errorCode })
      setStep(3)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Envoi impossible. Vérifiez votre connexion puis réessayez.")
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!done) return
    setBusy(true)
    const res = await cancelSocialPostAction(done.postId)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    window.location.assign(backHref)
  }

  const big = "flex min-h-[52px] w-full items-center justify-center rounded-xl px-4 font-semibold disabled:opacity-45"
  const primary = `${big} bg-primary text-primary-foreground`
  const outline = `${big} border border-border text-foreground`
  const ratio = format === "square" ? "aspect-square" : "aspect-[4/5]"

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 pb-40 md:pb-0">
      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {step === 1 && (
        <>
          <h1 className="text-2xl font-bold text-foreground">Vos photos ?</h1>
          <div className="grid grid-cols-2 gap-2">
            {(["before", "after"] as Slot[]).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => inputs[slot].current?.click()}
                className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border font-semibold text-muted-foreground"
              >
                {photos[slot] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photos[slot]!.url} alt={LABELS[slot]} className="h-full w-full object-cover" />
                ) : (
                  `+ ${LABELS[slot]}`
                )}
                {photos[slot] && (
                  <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">{LABELS[slot]}</span>
                )}
                <input
                  ref={inputs[slot]}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => pick(slot, e.target.files?.[0])}
                />
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Touchez une case : appareil photo ou galerie.</p>
          <div className="fixed inset-x-0 bottom-16 z-20 bg-background/95 px-4 pb-3 pt-2 md:static md:bg-transparent md:p-0">
            <button
              type="button"
              disabled={chosen.length === 0 || busy}
              onClick={() => (autoPublish ? send("evening", "portrait", suggestedCaption) : setStep(2))}
              className={primary}
            >
              {busy ? "Envoi…" : "Continuer"}
            </button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="text-2xl font-bold text-foreground">C&apos;est bon ?</h1>
          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border text-center text-sm">
            {(["square", "portrait"] as SocialFormat[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFormat(f)}
                className={`min-h-[44px] ${format === f ? "bg-primary font-semibold text-primary-foreground" : "text-foreground"}`}
              >
                {f === "square" ? "Carré" : "Portrait"}
              </button>
            ))}
          </div>
          <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto md:grid md:grid-cols-2">
            {chosen.map((slot, i) => (
              <div key={slot} className={`relative w-full flex-none snap-center overflow-hidden rounded-xl md:flex-auto ${ratio}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photos[slot]!.url} alt={LABELS[slot]} className="h-full w-full object-cover" />
                <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
                  {LABELS[slot]}
                  {chosen.length > 1 ? ` · ${i + 1}/${chosen.length}` : ""}
                  {/* Indice de la maquette, sur mobile seulement (sur ordinateur les deux photos sont côte à côte). */}
                  {chosen.length > 1 && i === 0 ? <span className="md:hidden"> — glisser pour voir l&apos;après</span> : null}
                </span>
              </div>
            ))}
          </div>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={5}
            maxLength={2200}
            aria-label="Légende"
            className="rounded-xl border border-border bg-card p-3 text-sm leading-relaxed text-foreground"
          />
          <p className="text-sm text-muted-foreground">Touchez la légende pour la modifier.</p>
          <div className="fixed inset-x-0 bottom-16 z-20 flex flex-col gap-2 bg-background/95 px-4 pb-3 pt-2 md:static md:bg-transparent md:p-0">
            <button type="button" disabled={busy} onClick={() => send("evening", format, caption)} className={primary}>
              {busy ? "Envoi…" : `Publier ${eveningLabel}`}
            </button>
            <button type="button" disabled={busy} onClick={() => send("now", format, caption)} className={outline}>
              Publier maintenant
            </button>
          </div>
        </>
      )}

      {step === 3 && done && (
        <>
          <span
            className={`self-start rounded-full px-2.5 py-0.5 text-xs font-bold ${
              done.status === "published"
                ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"
                : done.status === "failed"
                  ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                  : "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
            }`}
          >
            {done.status === "published" ? "Publié" : done.status === "failed" ? "Échec" : "Programmé"}
          </span>
          <h1 className="text-2xl font-bold text-foreground">
            {done.status === "published"
              ? "C'est en ligne sur Instagram"
              : done.status === "failed"
                ? "La publication n'est pas partie"
                : done.errorCode
                  ? "Instagram ne répond pas, nouvel essai dans 30 min"
                  : `C'est prévu ${eveningLabel}`}
          </h1>
          {done.status === "failed" && <p className="text-sm text-muted-foreground">{failureMessage(done.errorCode)}</p>}
          {chosen.length > 0 && (
            <div className={`relative overflow-hidden rounded-xl ${ratio}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[chosen[chosen.length - 1]]!.url} alt="Aperçu" className="h-full w-full object-cover" />
            </div>
          )}
          <div className="fixed inset-x-0 bottom-16 z-20 flex flex-col gap-2 bg-background/95 px-4 pb-3 pt-2 md:static md:bg-transparent md:p-0">
            <Link href={backHref} className={primary}>
              Terminé
            </Link>
            {done.status === "scheduled" && (
              <button type="button" disabled={busy} onClick={cancel} className={outline}>
                Annuler la publication
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
