/**
 * L108 — Logique PURE du tunnel `/r/<slug>` (3 étapes) et de son paiement.
 *
 * Étapes internes de BookingV2 en mode tunnel (l'étape 0 « prestation » est la
 * liste de la page du lien) : 1 Véhicule · 2 Coordonnées + lieu · 3 Date + récapitulatif.
 */

import { withTenant } from "@/lib/tenant-link"
import { bookingLinkPath } from "@/lib/tenant-shared"
import { fromVehicleSelections } from "@/lib/booking/v2"
import { buildDraftKey, parseDraft, type BookingDraft } from "@/lib/booking/draft"

export const TUNNEL_STEP_LABELS = ["Véhicule", "Coordonnées", "Date et heure"] as const

/** Portée du brouillon local : séparée par slug (le domaine racine porte tous les tenants). */
export function tunnelDraftScope(slug: string): string {
  return `r-${slug}`
}

/**
 * Paiement confirmé : supprime le brouillon de ce slug dont la référence en
 * attente est celle de la réservation payée (sinon « Reprendre » la doublerait).
 * Les stockages sont passés en fonctions : leur seul accès peut lever.
 */
export function clearPaidTunnelDraft(
  storages: (() => Pick<Storage, "getItem" | "removeItem">)[],
  slug: string,
  reference: string,
): void {
  const key = buildDraftKey(tunnelDraftScope(slug))
  for (const open of storages) {
    try {
      const storage = open()
      if (parseDraft(storage.getItem(key))?.pendingPayment?.reference === reference) storage.removeItem(key)
    } catch {
      /* stockage indisponible */
    }
  }
}

/** Lien interne au tunnel (liste ou prestation), mode widget conservé. */
export function tunnelHref(slug: string, opts: { serviceId?: number; embed?: boolean } = {}): string {
  const q = new URLSearchParams()
  if (opts.serviceId != null) q.set("service", String(opts.serviceId))
  if (opts.embed) q.set("embed", "1")
  const s = q.toString()
  return `${bookingLinkPath(slug)}${s ? `?${s}` : ""}`
}

/** Page de paiement du tunnel à partir du `payUrl` renvoyé par createBookingAction. */
export function tunnelPayPath(slug: string, payUrl: string, reference: string): string | null {
  const m = /^\/reservation\/paiement\/(\d+)$/.exec(payUrl)
  if (!m) return null
  return `${bookingLinkPath(slug)}/paiement/${m[1]}?ref=${encodeURIComponent(reference)}`
}

/**
 * Chemin de retour Stripe. `returnTo` ne fait que CHOISIR entre deux chemins
 * construits ici depuis le slug résolu côté serveur : jamais d'URL du navigateur.
 */
export function checkoutReturnPath(returnTo: unknown, slug: string, bookingId: number): string {
  const tail = `/paiement/${bookingId}/retour?session_id={CHECKOUT_SESSION_ID}`
  if (returnTo === "tunnel") return `${bookingLinkPath(slug)}${tail}`
  return withTenant(`/reservation${tail}`, slug)
}

/** Validité des étapes (index 1 à 3 ; l'index 0 n'est jamais affiché en tunnel). */
export function tunnelStepValid(i: {
  vehiclesComplete: boolean
  contactValid: boolean
  locationReady: boolean
  hasSlot: boolean
  canConfirm: boolean
}): boolean[] {
  return [true, i.vehiclesComplete, i.contactValid && i.locationReady, i.hasSlot && i.locationReady && i.canConfirm]
}

/**
 * Étape rouverte à la reprise d'un brouillon. Le lieu et le calcul du déplacement
 * ne sont pas enregistrés : sans lieu vérifié, au plus l'étape 2 (sinon le total
 * affiché ignorerait le déplacement facturé par le serveur).
 */
export function tunnelResumeStep(savedStep: number, locationReady: boolean): number {
  return Math.min(Math.max(savedStep, 1), locationReady ? 3 : 2)
}

/**
 * Reprise proposée seulement si le brouillon vise la prestation de l'adresse
 * (titre et prix affichés). Un brouillon avec paiement en attente ou payé n'est jamais
 * proposé (risque de double réservation) : il est effacé à l'ouverture.
 */
export function tunnelOffersResume(draft: BookingDraft, serviceId: number | null): boolean {
  return !draft.pendingPayment && fromVehicleSelections(draft.vehicles).serviceId === serviceId
}

/** Paramètres de suivi publicitaire conservés par la redirection vers /r. */
const TRACKING_PARAM = /^(utm_[a-z0-9_]+|gclid|gbraid|wbraid|fbclid|ttclid|msclkid)$/

/**
 * Ancienne page `/reservation` → `/r/<slug>` quand elle servait de lien partagé :
 * entreprises « réservation seule » (sans site) uniquement. Une entreprise avec un
 * site utilise la même adresse pour ses boutons « Réserver » : jamais redirigée,
 * pas plus que le widget, `view=both` ou un site sur mesure.
 * `slug` = tenant résolu côté serveur, jamais un paramètre du navigateur.
 */
export function legacyReservationRedirect(i: {
  slug: string
  onboardingIntent: string | null | undefined
  customSiteKey: string | null | undefined
  searchParams: Record<string, string | string[] | undefined>
}): string | null {
  if (i.onboardingIntent !== "booking_only" || i.customSiteKey) return null
  if (i.searchParams.embed === "1" || i.searchParams.view === "both") return null
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(i.searchParams)) {
    if (key !== "service" && !TRACKING_PARAM.test(key)) continue
    for (const v of Array.isArray(value) ? value : [value]) if (v != null) q.append(key, v)
  }
  const s = q.toString()
  return `${bookingLinkPath(i.slug)}${s ? `?${s}` : ""}`
}

export function tunnelStepHint(i: {
  contactValid: boolean
  locationType: string | null
  locationReady: boolean
  hasSlot: boolean
  pricingIssue: boolean
}): (string | null)[] {
  return [
    null,
    "Renseignez le type, la marque et le modèle.",
    !i.contactValid
      ? "Complétez vos coordonnées."
      : i.locationType === null
        ? "Choisissez où réaliser la prestation."
        : !i.locationReady
          ? "Vérifiez votre adresse d'intervention."
          : null,
    !i.hasSlot
      ? "Choisissez un créneau."
      : i.pricingIssue
        ? "Le prix n'a pas pu être vérifié."
        : !i.locationReady
          ? "Vérifiez votre adresse d'intervention."
          : "Calcul du prix en cours…",
  ]
}

/** Étape à rouvrir après un refus serveur (créneau pris, adresse hors zone). */
export function tunnelRetryStep(code: string | undefined): number | null {
  if (code === "slot_taken") return 3
  if (code === "out_of_range") return 2
  return null
}
