"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { upload } from "@vercel/blob/client"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { cancelSocialPostAction, createSocialPostAction } from "@/app/admin/(dashboard)/flow/instagram/actions"
import { SOCIAL_FORMATS } from "@/lib/flow/social/config"
import type { PostLayout } from "@/lib/flow/social/library"
import { mediaPrefix } from "@/lib/flow/social/media-path"
import { failureMessage } from "@/lib/flow/social/messages"

type Slot = "before" | "after"
type Picked = { file: File; url: string }
type Done = { postId: number; status: "scheduled" | "published" | "failed"; errorCode?: string | null; layoutFallback?: boolean }
export type WizardTexts = {
  before: string
  after: string
  swipeHint: string
  reminder: string
  sideBySide: string
  swipe: string
}

const LABELS: Record<Slot, string> = { before: "Avant", after: "Après" }

/** Recadre au centre et exporte en JPEG portrait 4:5 (1080×1350). */
async function toJpeg(file: File): Promise<Blob> {
  const { width, height } = SOCIAL_FORMATS.portrait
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
 * L134 — format « côte à côte » ou « glisser » (image rendue par le serveur), légende de la
 * bibliothèque, rappel avant publication ; toujours en portrait 4:5.
 */
export function NewPostWizard({
  companyId,
  suggestedCaption,
  defaultLayout,
  texts,
  labelColors = null,
  eveningLabel,
  autoPublish,
  bookingId,
  backHref,
}: {
  companyId: number
  suggestedCaption: string
  defaultLayout: PostLayout
  texts: WizardTexts
  /** Couleur de la marque des étiquettes (comme l'image serveur) ; null : pastille sombre. */
  labelColors?: { background: string; color: string } | null
  eveningLabel: string
  autoPublish: boolean
  bookingId: number | null
  backHref: string
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [photos, setPhotos] = useState<Partial<Record<Slot, Picked>>>({})
  const [layout, setLayout] = useState<PostLayout>(defaultLayout)
  const [caption, setCaption] = useState(suggestedCaption)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const inputs = { before: useRef<HTMLInputElement>(null), after: useRef<HTMLInputElement>(null) }
  const [ask, confirmDialog] = useConfirm()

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

  async function send(when: "now" | "evening", lay: PostLayout, text: string) {
    setBusy(true)
    setError(null)
    try {
      const paths: string[] = []
      for (const slot of chosen) {
        let jpeg: Blob
        try {
          jpeg = await toJpeg(photos[slot]!.file)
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
      const res = await createSocialPostAction({ mediaPaths: paths, format: "portrait", layout: lay, caption: text, when, bookingId })
      if (!res.ok) throw new Error(res.error)
      setDone({ postId: res.postId, status: res.status, errorCode: res.errorCode, layoutFallback: res.layoutFallback === true })
      setStep(3)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Envoi impossible. Vérifiez votre connexion puis réessayez.")
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!done) return
    if (!(await ask({ title: "Annuler cette publication ?", description: "Elle ne sera pas publiée sur Instagram.", confirmLabel: "Oui, annuler la publication" }))) return
    setBusy(true)
    const res = await cancelSocialPostAction(done.postId)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    window.location.assign(backHref)
  }

  const big = "flex min-h-[52px] w-full items-center justify-center rounded-xl px-4 font-semibold disabled:opacity-45"
  const primary = `${big} bg-primary text-primary-foreground`
  const outline = `${big} border border-border text-foreground`
  const ratio = "aspect-[4/5]"
  const pair = chosen.length === 2
  const pill = `absolute left-2.5 top-3 rounded-full px-2.5 py-0.5 text-sm font-semibold tracking-[0.12em] ${
    labelColors ? "" : "bg-slate-900/80 text-white"
  }`
  const pillStyle = labelColors ? { backgroundColor: labelColors.background, color: labelColors.color } : undefined
  const swipePair = pair && layout === "swipe"
  const reminder = (
    <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-foreground dark:border-amber-800 dark:bg-amber-950/40">
      {texts.reminder}
    </p>
  )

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
          {autoPublish && reminder}
          <div className="fixed inset-x-0 bottom-16 z-20 bg-background/95 px-4 pb-3 pt-2 md:static md:bg-transparent md:p-0">
            <button
              type="button"
              disabled={chosen.length === 0 || busy}
              onClick={() => (autoPublish ? send("evening", defaultLayout, suggestedCaption) : setStep(2))}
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
          {pair && (
            <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border text-center text-sm" role="group" aria-label="Format">
              {(
                [
                  ["side-by-side", texts.sideBySide],
                  ["swipe", texts.swipe],
                ] as Array<[PostLayout, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={layout === value}
                  onClick={() => setLayout(value)}
                  className={`min-h-[44px] ${layout === value ? "bg-primary font-semibold text-primary-foreground" : "text-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-3 md:grid md:grid-cols-2">
            {pair && layout === "side-by-side" ? (
              // Aperçu de l'image unique générée par le serveur (avant à gauche, après à droite).
              <div className={`grid grid-cols-2 gap-0.5 overflow-hidden rounded-xl bg-white ${ratio}`}>
                {(["before", "after"] as Slot[]).map((slot) => (
                  <div key={slot} className="relative overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photos[slot]!.url} alt={LABELS[slot]} className="h-full w-full object-cover" />
                    <span className={pill} style={pillStyle}>
                      {slot === "before" ? texts.before : texts.after}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              // « Glisser » : carrousel sur mobile ; sur ordinateur, les deux images côte à côte sur toute
              // la largeur (texte incrusté sur la 1re), la légende en dessous, comme l'aperçu validé.
              <div
                className={`flex snap-x snap-mandatory gap-2 overflow-x-auto ${
                  swipePair ? "md:col-span-2 md:grid md:grid-cols-2 md:overflow-visible" : ""
                }`}
              >
                {chosen.map((slot, i) => (
                  <div
                    key={slot}
                    className={`relative flex-none snap-center overflow-hidden rounded-xl ${pair ? "w-[88%] md:w-auto" : "w-full"} ${ratio}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photos[slot]!.url} alt={LABELS[slot]} className="h-full w-full object-cover" />
                    {pair && (
                      <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
                        {i + 1}/{chosen.length}
                      </span>
                    )}
                    {pair && i === 0 && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/70 p-3.5 text-center text-sm font-semibold text-white">
                        {texts.swipeHint}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={12}
              maxLength={2200}
              aria-label="Légende"
              className={`rounded-xl border border-border bg-card p-3 text-sm leading-relaxed text-foreground ${swipePair ? "md:col-span-2" : ""}`}
            />
          </div>
          <p className="text-sm text-muted-foreground">Touchez la légende pour la modifier.</p>
          {reminder}
          <div className="fixed inset-x-0 bottom-16 z-20 flex flex-col gap-2 bg-background/95 px-4 pb-3 pt-2 md:static md:bg-transparent md:p-0">
            <button type="button" disabled={busy} onClick={() => send("evening", pair ? layout : defaultLayout, caption)} className={primary}>
              {busy ? "Envoi…" : `Publier ${eveningLabel}`}
            </button>
            <button type="button" disabled={busy} onClick={() => send("now", pair ? layout : defaultLayout, caption)} className={outline}>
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
          {done.layoutFallback && (
            <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-foreground dark:border-amber-800 dark:bg-amber-950/40">
              Mise en page indisponible : vos photos sont publiées telles quelles, sans les étiquettes.
            </p>
          )}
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
      {confirmDialog}
    </div>
  )
}
