"use client"

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Camera, Check, Copy, Loader2, Trash2 } from "lucide-react"
import { upload } from "@vercel/blob/client"
import {
  deleteVisitPhotoAction,
  finishVisitAction,
  recordVisitPhotoAction,
  saveVisitNoteAction,
  setVisitShareAction,
} from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Switch } from "@/components/ui/switch"
import { formatPrice } from "@/lib/format"
import { BILLING_SETTINGS_PATH } from "@/lib/invoice/legal-mentions"
import { withTenant } from "@/lib/tenant-link"
import { cn } from "@/lib/utils"
import {
  draftKey,
  MAX_NOTE_LENGTH,
  PAYMENT_METHODS,
  readDraft,
  visitPhotoPrefix,
  writeDraft,
  type PaymentMethod,
  type VisitPhotoKind,
  visitShareNotice,
} from "@/lib/visits/rules"

export type VisitFlowPhoto = { kind: VisitPhotoKind; pathname: string; url: string }

const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "Espèces", card: "Carte", transfer: "Virement", other: "Autre" }
const card = "rounded-2xl border border-border bg-card p-4 sm:p-5"

/** Photo réduite en JPEG (1600 px au plus) avant l'envoi ; l'original si le navigateur ne sait pas. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82))
    return blob ?? file
  } catch {
    return file
  }
}

/**
 * L107 — sous le message d'erreur quand la facture existe : accès au brouillon (et aux
 * réglages si le profil vendeur est incomplet). Le motif est reconnu au texte des messages
 * de `lib/invoice/legal-mentions.ts`.
 */
export function FinishRefusal({ error, invoiceId, tenant, canManage = true }: { error: string; invoiceId: number; tenant: string | null; canManage?: boolean }) {
  const refused = error.startsWith("Impossible d'émettre la facture")
  // L93 : factures et réglages sont fermés au Collaborateur.
  if (!canManage) return <p className="mt-2 text-sm font-semibold text-foreground">Le paiement n&apos;est pas enregistré : prévenez votre gérant.</p>
  return (
    <div className="mt-2 flex flex-col gap-2">
      {refused ? <p className="text-sm font-semibold text-foreground">Le paiement n&apos;est pas encore enregistré.</p> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Link href={withTenant(`/admin/factures/${invoiceId}`, tenant)} className={refused ? btnPrimary : btnOutline}>
          {refused ? "Compléter la facture" : "Voir la facture"}
        </Link>
        {refused && error.includes(BILLING_SETTINGS_PATH) ? (
          <Link href={withTenant("/admin/parametres?tab=invoicing", tenant)} className={btnOutline}>
            Ouvrir les réglages de facturation
          </Link>
        ) : null}
      </div>
    </div>
  )
}

/**
 * L105 — écran « Fin de visite » (téléphone d'abord) : photos avant/après, compte rendu
 * interne (brouillon gardé sur le téléphone), encaissement via les actions existantes,
 * message prêt à copier pour le prochain rendez-vous. Les photos ne partent au client que si
 * l'interrupteur d'envoi est activé (L160).
 */
export function VisitFlow(p: {
  bookingId: number
  companyId: number
  tenant: string | null
  title: string
  status: string
  backHref: string
  photos: VisitFlowPhoto[]
  note: string
  /** Migration appliquée : photos et compte rendu disponibles. */
  reportReady: boolean
  /** L160 — migration appliquée : envoi au client proposé, et état initial de l'interrupteur. */
  shareReady?: boolean
  sendPhotos?: boolean
  /** Reste à payer estimé (centimes) ; null si inconnu ici. */
  remainingCents: number | null
  remainingKnown: boolean
  paidInFull: boolean
  /** Avertissements de paiement (acompte, paiement en ligne). */
  notes?: string[]
  message: string
  sameServices: string
  /** L129 — « Débrief en 20 secondes » (absent sans migration ou sans Flow). */
  debrief?: ReactNode
  /** L93 : faux pour le Collaborateur (pas de lien vers les factures). */
  canManage?: boolean
}) {
  const canManage = p.canManage ?? true
  const router = useRouter()
  const [photos, setPhotos] = useState(p.photos)
  const [note, setNote] = useState(p.note)
  const [noteState, setNoteState] = useState<"idle" | "saving" | "saved" | "offline">("idle")
  const [method, setMethod] = useState<PaymentMethod>("card")
  const [amount, setAmount] = useState(p.remainingCents && p.remainingCents > 0 ? (p.remainingCents / 100).toFixed(2).replace(".", ",") : "")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ invoiceId: number | null; collectedCents: number } | null>(null)
  // L107 : facture liée au dernier refus ; ses boutons ne suivent que SON message.
  const [failed, setFailed] = useState<{ invoiceId: number; error: string } | null>(null)
  const [uploading, setUploading] = useState<VisitPhotoKind | null>(null)
  const [copied, setCopied] = useState(false)
  const [sendPhotos, setSendPhotos] = useState(p.sendPhotos ?? false)
  const [shareError, setShareError] = useState<string | null>(null)
  // L160 : état à l'ouverture, puis ce qui est parti si la visite est terminée depuis cet écran.
  const [openedCompleted] = useState(p.status === "completed")
  const [sentAtFinish, setSentAtFinish] = useState<boolean | null>(null)
  const [pending, startTransition] = useTransition()
  // Garde contre le double appui : posée AVANT la transition, jamais relâchée après un succès.
  const busy = useRef(false)
  const key = draftKey(p.companyId, p.bookingId)

  // Brouillon local (compte rendu seulement, 7 jours) : repris s'il est plus récent que l'enregistré.
  useEffect(() => {
    if (!p.reportReady) return
    try {
      const draft = readDraft(window.localStorage.getItem(key), new Date())
      if (draft !== null && draft !== p.note) setNote(draft)
      else if (draft === null) window.localStorage.removeItem(key)
    } catch {
      /* stockage local indisponible : rien à reprendre */
    }
  }, [key, p.note, p.reportReady])

  function onNoteChange(value: string) {
    setNote(value)
    setNoteState("idle")
    try {
      window.localStorage.setItem(key, writeDraft(value, new Date()))
    } catch {
      /* stockage local plein ou interdit */
    }
  }

  async function saveNote(): Promise<boolean> {
    if (!p.reportReady) return true
    setNoteState("saving")
    try {
      const r = await saveVisitNoteAction(p.bookingId, note)
      if (!r.ok) {
        setNoteState("offline")
        setError(r.error)
        return false
      }
      window.localStorage.removeItem(key)
      setNoteState("saved")
      return true
    } catch {
      setNoteState("offline")
      return false
    }
  }

  async function addPhoto(kind: VisitPhotoKind, file: File | undefined) {
    if (!file) return
    setError(null)
    setUploading(kind)
    try {
      const body = await shrink(file)
      const blob = await upload(`${visitPhotoPrefix(p.companyId, p.bookingId)}${kind}.jpg`, body, {
        access: "private",
        handleUploadUrl: withTenant("/api/admin/visit-photo", p.tenant),
        contentType: body.type || "image/jpeg",
      })
      const r = await recordVisitPhotoAction(p.bookingId, kind, blob.pathname)
      if (!r.ok) throw new Error(r.error)
      setPhotos((list) => [
        ...list,
        { kind, pathname: blob.pathname, url: `/api/admin/visit-photo/media?p=${encodeURIComponent(blob.pathname)}` },
      ])
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "La photo n'a pas pu être envoyée.")
    } finally {
      setUploading(null)
    }
  }

  const [ask, confirmDialog] = useConfirm()

  async function removePhoto(pathname: string) {
    if (!(await ask({ title: "Supprimer cette photo ?", description: "Elle sera définitivement perdue." }))) return
    setError(null)
    const r = await deleteVisitPhotoAction(p.bookingId, pathname)
    if (!r.ok) return setError(r.error)
    setPhotos((list) => list.filter((x) => x.pathname !== pathname))
  }

  async function toggleSend(value: boolean) {
    setSendPhotos(value)
    setShareError(null)
    const r = await setVisitShareAction(p.bookingId, value).catch(() => ({ ok: false as const, error: "Choix non enregistré. Réessayez." }))
    if (!r.ok) {
      setSendPhotos(!value)
      setShareError(r.error)
    }
  }

  const amountCents = Math.round(Number(amount.replace(/\s/g, "").replace(",", ".")) * 100)
  // Sans la migration, le verrou d'encaissement n'existe pas : on encaisse depuis la facture.
  const canCollect = p.reportReady && !p.paidInFull && (p.remainingKnown ? (p.remainingCents ?? 0) > 0 : true)
  const validAmount = Number.isFinite(amountCents) && amountCents > 0
  const shownAmount = validAmount ? Math.min(amountCents, p.remainingKnown && p.remainingCents ? p.remainingCents : amountCents) : null

  function finish(collect: boolean) {
    if (busy.current || pending) return
    if (collect && !validAmount) return setError("Indiquez le montant encaissé.")
    busy.current = true
    setError(null)
    setFailed(null)
    startTransition(async () => {
      await saveNote()
      const r = await finishVisitAction({
        bookingId: p.bookingId,
        collect: collect ? { method, amountCents: shownAmount ?? amountCents } : null,
        ...(p.shareReady ? { sendPhotos } : {}),
      })
      if (p.status !== "completed" && (r.ok || r.completed)) setSentAtFinish(sendPhotos && photos.length > 0)
      if (!r.ok) {
        // La visite a pu être terminée : on rafraîchit pour afficher le vrai état.
        busy.current = false
        setError(r.error)
        if (r.invoiceId) setFailed({ invoiceId: r.invoiceId, error: r.error })
        router.refresh()
        return
      }
      setDone({ invoiceId: r.invoiceId, collectedCents: r.collectedCents })
      router.refresh()
    })
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(p.message)
      setCopied(true)
    } catch {
      setError("Copie impossible : sélectionnez le message à la main.")
    }
  }

  const finished = p.status === "completed" || done !== null
  const shareNotice = visitShareNotice({ send: sendPhotos, completed: finished, openedCompleted, sentAtFinish })

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link href={p.backHref} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Retour
      </Link>
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Fin de visite</h1>
        <p className="mt-1 text-sm text-muted-foreground">{p.title}</p>
      </header>

      {p.reportReady ? (
        <>
          <section aria-labelledby="photos-title" className={card}>
            <h2 id="photos-title" className="text-base font-semibold text-foreground">
              Photos
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["before", "after"] as const).map((kind) => (
                <div key={kind} className="flex min-w-0 flex-col gap-2">
                  <label
                    className={cn(
                      "flex h-24 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border text-sm text-muted-foreground hover:border-primary",
                      uploading === kind && "opacity-60",
                    )}
                  >
                    {uploading === kind ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
                    + {kind === "before" ? "Avant" : "Après"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={uploading !== null}
                      onChange={(e) => {
                        void addPhoto(kind, e.target.files?.[0])
                        e.target.value = ""
                      }}
                    />
                  </label>
                  {photos
                    .filter((x) => x.kind === kind)
                    .map((x) => (
                      <div key={x.pathname} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par une route vérifiée */}
                        <img src={x.url} alt={kind === "before" ? "Photo avant" : "Photo après"} className="aspect-square w-full rounded-xl object-cover" />
                        <button
                          type="button"
                          onClick={() => void removePhoto(x.pathname)}
                          className="absolute right-1 top-1 flex size-11 items-center justify-center rounded-full bg-background/90 text-foreground"
                          aria-label="Supprimer la photo"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                </div>
              ))}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Appareil photo ou galerie.{" "}
              {p.shareReady ? "Envoyées au client seulement si vous activez l'envoi." : "Photos internes, jamais envoyées au client."}
            </p>
            {p.shareReady ? (
              <>
                <label className="mt-2 flex min-h-12 items-center justify-between gap-3 text-sm font-medium text-foreground">
                  Envoyer l&apos;avant / après au client
                  <Switch checked={sendPhotos} onCheckedChange={(v) => void toggleSend(v)} />
                </label>
                {shareNotice ? <p className="text-sm text-muted-foreground">{shareNotice}</p> : null}
                {shareError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {shareError}
                  </p>
                ) : null}
              </>
            ) : null}
          </section>

          <section aria-labelledby="report-title" className={card}>
            <h2 id="report-title" className="text-base font-semibold text-foreground">
              Compte rendu
            </h2>
            <textarea
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              onBlur={() => void saveNote()}
              maxLength={MAX_NOTE_LENGTH}
              rows={4}
              placeholder="Note interne : état du véhicule, produits utilisés, points à surveiller…"
              className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-base"
            />
            <p className="text-sm text-muted-foreground">
              {noteState === "saving"
                ? "Enregistrement…"
                : noteState === "saved"
                  ? "Enregistré."
                  : noteState === "offline"
                    ? "Pas de connexion : gardé sur ce téléphone, réessayez plus tard."
                    : "Gardé sur ce téléphone si la connexion coupe."}
            </p>
          </section>
        </>
      ) : (
        <p className={cn(card, "text-sm text-muted-foreground")}>Photos et compte rendu bientôt disponibles.</p>
      )}

      {p.debrief ?? null}

      <section aria-labelledby="pay-title" className={card}>
        <h2 id="pay-title" className="text-base font-semibold text-foreground">
          Encaissement
        </h2>
        {done ? (
          <div className="mt-2 flex flex-col gap-2">
            <p className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Check className="size-5 text-primary" aria-hidden="true" />
              {done.collectedCents > 0 ? `Visite terminée · ${formatPrice(done.collectedCents)} encaissés` : "Visite terminée"}
            </p>
            {canManage && done.invoiceId ? (
              <Link href={withTenant(`/admin/factures/${done.invoiceId}`, p.tenant)} className={btnOutline}>
                Voir la facture
              </Link>
            ) : null}
          </div>
        ) : !canCollect ? (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {!p.reportReady
                ? canManage
                  ? "Encaissez depuis la facture de la réservation."
                  : "L'encaissement se fait avec votre gérant."
                : p.paidInFull
                  ? "Déjà payé en ligne. Rien à encaisser."
                  : "Rien à encaisser."}
            </p>
            {!finished ? (
              <button type="button" onClick={() => finish(false)} disabled={pending} className={btnPrimary}>
                {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                Terminer la visite
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 flex flex-col gap-3">
            {p.remainingKnown && p.remainingCents !== null ? (
              <p className="text-sm text-muted-foreground">Reste à payer : {formatPrice(p.remainingCents)}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Le montant exact est calculé sur la facture (TVA comprise).</p>
            )}
            {p.notes?.map((n) => (
              <p key={n} className="text-sm font-semibold text-foreground">
                {n}
              </p>
            ))}
            <div role="radiogroup" aria-label="Moyen de paiement" className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(btnOutline, method === m && "border-primary bg-primary/10 text-primary")}
                >
                  {METHOD_LABEL[m]}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm text-muted-foreground">
              Montant encaissé (€)
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl border border-border bg-background px-3 text-base text-foreground"
              />
            </label>
            <p className="text-sm text-muted-foreground">
              La facture est créée et émise, puis le paiement est enregistré (jamais au-delà du solde).{" "}
              <span className="font-semibold text-foreground">L&apos;émission attribue un numéro de facture définitif.</span>
            </p>
            <button type="button" onClick={() => finish(true)} disabled={pending || !validAmount} className={btnPrimary}>
              {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {finished ? "Encaisser" : "Terminer et encaisser"}
              {shownAmount ? ` ${formatPrice(shownAmount)}` : ""}
            </button>
            {!finished ? (
              <button type="button" onClick={() => finish(false)} disabled={pending} className={btnOutline}>
                Terminer sans encaisser
              </button>
            ) : null}
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {failed && failed.error === error ? <FinishRefusal canManage={canManage} error={failed.error} invoiceId={failed.invoiceId} tenant={p.tenant} /> : null}
        {!finished ? (
          <p className="mt-2 text-sm text-muted-foreground">Le client reçoit l&apos;e-mail habituel de fin de prestation.</p>
        ) : null}
      </section>

      <section aria-labelledby="next-visit-title" className={card}>
        <h2 id="next-visit-title" className="text-base font-semibold text-foreground">
          Prochain rendez-vous
        </h2>
        {p.sameServices ? (
          <p className="text-sm text-muted-foreground">Même prestation que la dernière fois : {p.sameServices}</p>
        ) : null}
        <p className="mt-2 whitespace-pre-line rounded-xl bg-muted p-3 text-sm text-foreground">{p.message}</p>
        <button type="button" onClick={() => void copyMessage()} className={cn(btnOutline, "mt-2 w-full")}>
          {copied ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
          {copied ? "Message copié" : "Copier le message avec mon lien"}
        </button>
      </section>
      {confirmDialog}
    </div>
  )
}
