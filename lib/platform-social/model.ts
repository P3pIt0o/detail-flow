import { MAX_CAPTION_LENGTH, MAX_UPLOAD_BYTES } from "@/lib/flow/social/config"
import { isPlatformMediaPath, isVideoPath } from "@/lib/flow/social/media-path"
import { zonedDateTime } from "@/lib/flow/social/schedule"

/**
 * L182 — planificateur Instagram de la plateforme : types, textes et contrôle de la saisie.
 * Fichier PUR (importable côté navigateur).
 */

export const PLATFORM_SLOTS = ["detailflow", "groomflow"] as const
export type PlatformSlot = (typeof PLATFORM_SLOTS)[number]
export const SLOT_LABELS: Record<PlatformSlot, string> = { detailflow: "DetailFlow", groomflow: "GroomFlow" }

export function isSlot(v: unknown): v is PlatformSlot {
  return (PLATFORM_SLOTS as readonly unknown[]).includes(v)
}

export const POST_KINDS = ["image", "carousel", "story", "reel"] as const
export type PostKind = (typeof POST_KINDS)[number]
export const KIND_LABELS: Record<PostKind, string> = { image: "Image", carousel: "Carrousel", story: "Story", reel: "Reel" }

export const PLATFORM_TIMEZONE = "Europe/Zurich"
export const MAX_IMAGE_BYTES = MAX_UPLOAD_BYTES
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024
export const MAX_CAROUSEL = 10
/** Une saisie « maintenant » reste acceptée malgré le temps d'envoi du formulaire. */
const PAST_TOLERANCE_MS = 10 * 60 * 1000

export type FailureCode = "not_connected" | "reconnect" | "rejected" | "unavailable" | "timeout" | "check_instagram"

export const FAILURE_MESSAGES: Record<FailureCode, string> = {
  not_connected: "Le compte Instagram n'est pas connecté. Connectez-le puis réessayez.",
  reconnect: "La connexion à Instagram a expiré. Reconnectez le compte puis réessayez.",
  rejected: "Instagram a refusé le média. Programmez une nouvelle publication avec un autre média, ou réessayez.",
  unavailable: "Instagram n'a pas répondu après plusieurs essais. Réessayez plus tard.",
  timeout: "La vidéo n'a pas été prête à temps (délai dépassé). Réessayez.",
  check_instagram: "Vérifiez sur Instagram : la publication est peut-être déjà en ligne. Elle ne sera pas renvoyée.",
}

export const ACCOUNT_MISMATCH =
  "Compte non enregistré : il est déjà relié à l'autre emplacement, ou celui-ci est relié à un autre compte (déconnectez-le d'abord)."

export function failureMessage(code: string | null): string {
  return FAILURE_MESSAGES[code as FailureCode] ?? FAILURE_MESSAGES.unavailable
}

export type NewPost = {
  slot: PlatformSlot
  kind: PostKind
  mediaPaths: string[]
  caption: string
  taggedUsername: string | null
  scheduledAt: Date
  idempotencyKey: string
}

export type QueuedPlatformPost = {
  id: number
  slot: PlatformSlot
  kind: PostKind
  caption: string
  mediaPaths: string[]
  taggedUsername: string | null
  attempts: number
  containerId: string | null
}

export function cleanKey(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9._:-]{8,100}$/.test(v) ? v : null
}

function mediaError(kind: PostKind, paths: string[]): string | null {
  const videos = paths.filter(isVideoPath).length
  if (kind === "carousel") {
    return paths.length >= 2 && paths.length <= MAX_CAROUSEL && videos === 0 ? null : "Un carrousel contient 2 à 10 images JPEG."
  }
  if (paths.length !== 1) return "Choisissez un seul fichier."
  if (kind === "image" && videos) return "Une image doit être un fichier JPEG."
  if (kind === "reel" && !videos) return "Un reel doit être une vidéo MP4 ou MOV."
  return null
}

/** Contrôle d'une saisie (formulaire ou route protégée) : mêmes champs, mêmes règles. */
export function validatePost(input: unknown, now: Date): { ok: true; value: NewPost } | { ok: false; error: string } {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>
  const fail = (error: string) => ({ ok: false as const, error })
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")

  const slot = raw.account
  if (!isSlot(slot)) return fail("Compte inconnu : « detailflow » ou « groomflow ».")
  const kind = POST_KINDS.find((k) => k === raw.type)
  if (!kind) return fail("Type inconnu : image, carousel, story ou reel.")
  const idempotencyKey = cleanKey(raw.idempotencyKey)
  if (!idempotencyKey) return fail("Clé anti-doublon manquante ou invalide (idempotencyKey, 8 à 100 caractères).")

  const paths = Array.isArray(raw.mediaPaths) ? raw.mediaPaths : []
  if (paths.length === 0) return fail("Ajoutez un fichier.")
  if (!paths.every((p): p is string => isPlatformMediaPath(p as string)) || new Set(paths).size !== paths.length) {
    return fail("Fichier introuvable. Envoyez-le à nouveau.")
  }
  const media = mediaError(kind, paths)
  if (media) return fail(media)

  const caption = kind === "story" ? "" : text(raw.caption)
  if (caption.length > MAX_CAPTION_LENGTH) return fail(`La légende dépasse ${MAX_CAPTION_LENGTH} caractères.`)

  const tag = text(raw.tag).replace(/^@/, "")
  if (tag && !/^[A-Za-z0-9._]{1,30}$/.test(tag)) return fail("Indiquez un seul nom de compte Instagram, par exemple @atelier.")

  const scheduledAt = zonedDateTime(text(raw.date), text(raw.time), PLATFORM_TIMEZONE)
  if (!scheduledAt) return fail("Date ou heure invalide.")
  if (scheduledAt.getTime() < now.getTime() - PAST_TOLERANCE_MS) return fail("Cette date est passée. Choisissez-en une à venir.")

  return { ok: true, value: { slot, kind, mediaPaths: paths, caption, taggedUsername: tag || null, scheduledAt, idempotencyKey } }
}
