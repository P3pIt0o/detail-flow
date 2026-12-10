/**
 * L105 — fin de visite : règles PURES (aucune base, aucun réseau).
 * Chemins des photos (Blob privé), compte rendu, brouillon local, encaissement, message.
 */

export const VISIT_PHOTO_KINDS = ["before", "after"] as const
export type VisitPhotoKind = (typeof VISIT_PHOTO_KINDS)[number]
export type VisitPhoto = { kind: VisitPhotoKind; pathname: string }

/** L160 — durée de validité du lien de photos envoyé au client. */
export const SHARE_TTL_DAYS = 30
/** Photos gardées par visite (avant + après). */
export const MAX_PHOTOS_PER_VISIT = 12
export const MAX_NOTE_LENGTH = 4000
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
/** Brouillon du compte rendu gardé sur le téléphone. */
export const DRAFT_TTL_MS = 7 * 86_400_000

/** Moyens de paiement déjà proposés sur les factures (`PAYMENT_METHOD_LABEL`). */
export const PAYMENT_METHODS = ["cash", "card", "transfer", "other"] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export function isVisitPhotoKind(v: unknown): v is VisitPhotoKind {
  return typeof v === "string" && (VISIT_PHOTO_KINDS as readonly string[]).includes(v)
}

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return typeof v === "string" && (PAYMENT_METHODS as readonly string[]).includes(v)
}

/** Dossier Blob d'une visite : propre à l'entreprise ET à la réservation. */
export function visitPhotoPrefix(companyId: number, bookingId: number): string {
  return `visit-photos/company-${companyId}/booking-${bookingId}/`
}

/** L160 — galerie : sens d'un glissement horizontal (px). Vers la gauche = photo suivante. */
export function swipeStep(dx: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 40) return 0
  return dx < 0 ? 1 : -1
}

/**
 * L160 — message sous l'interrupteur d'envoi, une fois la visite terminée.
 * `openedCompleted` : visite déjà terminée à l'ouverture de l'écran. `sentAtFinish` : terminée
 * depuis cet écran, avec (true) ou sans (false) le lien ; null si on ne le sait pas.
 */
export function visitShareNotice(s: { send: boolean; completed: boolean; openedCompleted: boolean; sentAtFinish: boolean | null }): string | null {
  if (!s.send || !s.completed) return null
  const review = "qu'avec une demande d'avis, qui n'est pas toujours envoyée (par exemple si le client en a reçu une récemment)."
  if (!s.openedCompleted && s.sentAtFinish === true) {
    return "Lien vers les photos joint à l'e-mail de fin de prestation (si le client a une adresse e-mail)."
  }
  if (!s.openedCompleted && s.sentAtFinish === false) {
    return `Le lien n'a pas été joint à l'e-mail de fin de prestation, qui n'est pas renvoyé. Il ne peut plus partir ${review}`
  }
  return `La visite est déjà terminée : activer maintenant ne renvoie pas l'e-mail de fin de prestation. Si le lien n'y était pas, il ne peut partir ${review}`
}

/**
 * Chemin d'une photo de visite de CETTE entreprise ; null sinon (autre entreprise,
 * « .. », dossier vide, forme inattendue).
 */
export function parseVisitPhotoPath(companyId: number, pathname: unknown): { bookingId: number } | null {
  if (typeof pathname !== "string" || pathname.length > 300 || pathname.includes("..") || pathname.includes("\\")) return null
  const m = /^visit-photos\/company-(\d+)\/booking-(\d+)\/([A-Za-z0-9._-]+)$/.exec(pathname)
  if (!m || Number(m[1]) !== companyId) return null
  const bookingId = Number(m[2])
  return Number.isSafeInteger(bookingId) && bookingId > 0 ? { bookingId } : null
}

export function cleanNote(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, MAX_NOTE_LENGTH) : ""
}

/** Montant encaissé : centimes entiers, jamais négatif, jamais au-delà du solde. */
export function capToBalance(requestedCents: number, balanceCents: number): number {
  if (!Number.isFinite(requestedCents) || !Number.isFinite(balanceCents)) return 0
  return Math.max(0, Math.min(Math.round(requestedCents), Math.round(balanceCents)))
}

export function draftKey(companyId: number, bookingId: number): string {
  return `df-visit-draft:${companyId}:${bookingId}`
}

export function writeDraft(note: string, now: Date): string {
  return JSON.stringify({ note, savedAt: now.getTime() })
}

/** Brouillon encore valable (moins de 7 jours) ; null sinon. */
export function readDraft(raw: string | null, now: Date): string | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as { note?: unknown; savedAt?: unknown }
    if (typeof v.note !== "string" || typeof v.savedAt !== "number") return null
    return now.getTime() - v.savedAt <= DRAFT_TTL_MS ? v.note : null
  } catch {
    return null
  }
}

/** Message prêt à copier pour proposer le prochain rendez-vous (aucun prix). */
export function nextVisitMessage(p: {
  firstName: string | null
  services: string[]
  bookingUrl: string
  businessName: string | null
}): string {
  const hello = p.firstName ? `Bonjour ${p.firstName},` : "Bonjour,"
  const services = Array.from(new Set(p.services.filter((s) => s.trim())))
  const what = services.length ? ` (${services.join(", ")})` : ""
  const sign = p.businessName?.trim() ? `\n${p.businessName.trim()}` : ""
  return `${hello} merci pour votre confiance. Pour votre prochain rendez-vous${what}, vous pouvez réserver ici : ${p.bookingUrl}${sign}`
}
