/**
 * Helpers PURS du mini-CRM « fiches clients » (LOT clients v1).
 *
 * Aucune dépendance base/serveur : ce module est importable par le serveur ET
 * par les tests unitaires (sans DB). Il centralise la SÉMANTIQUE du
 * rapprochement client et des indicateurs, pour être prouvable unitairement.
 *
 * Invariants (voir la mission) :
 *  - Rapprochement PRIORITAIRE sur l'email normalisé, repli sur le téléphone.
 *  - Un téléphone identique MAIS un email contradictoire ne fusionne jamais :
 *    l'entité est marquée « à vérifier » (review), jamais agrégée aux totaux.
 *  - « Montant réservé » = somme des réservations NON annulées et NON
 *    marquées comme données de démonstration (jamais « CA » ni « encaissé »).
 *  - « Encaissé net » = paiements réellement encaissés − remboursements, via
 *    la relation fiable bookingId (jamais un rapprochement par coordonnées).
 *
 * Ce module ne contient AUCUNE condition propre à un tenant (aucune clé de site
 * codée en dur) : il s'applique à toutes les entreprises de la même façon.
 */

import { COLLECTED_STATUSES } from "@/lib/admin/financials"

/** Normalise un email pour le rapprochement (minuscule, sans espaces). null si vide. */
export function normalizeEmail(email?: string | null): string | null {
  const v = (email ?? "").trim().toLowerCase()
  return v || null
}

/**
 * Normalise un téléphone pour le rapprochement : chiffres uniquement.
 * Cohérent avec l'anti-doublon existant des fiches clients. null si vide.
 */
export function normalizePhone(phone?: string | null): string | null {
  const v = (phone ?? "").replace(/\D/g, "")
  return v || null
}

/** Coordonnées normalisées d'un point d'ancrage (fiche ou réservation). */
export interface AnchorContact {
  email: string | null
  phone: string | null
}

/** Coordonnées BRUTES d'une entité candidate (réservation, demande, fiche). */
export interface RawContact {
  email?: string | null
  phone?: string | null
}

export type MatchResult = "match" | "review" | "none"

/**
 * Classe une entité vis-à-vis de l'ancre :
 *  - "match"  : email identique, OU téléphone identique sans email contradictoire ;
 *  - "review" : téléphone identique MAIS email présent et différent → à vérifier ;
 *  - "none"   : aucun rapprochement fiable.
 *
 * `anchor` est fourni DÉJÀ normalisé ; l'entité est normalisée ici.
 */
export function classifyMatch(anchor: AnchorContact, entity: RawContact): MatchResult {
  const ee = normalizeEmail(entity.email)
  const ep = normalizePhone(entity.phone)
  const emailMatch = anchor.email != null && ee != null && ee === anchor.email
  if (emailMatch) return "match"
  const phoneMatch = anchor.phone != null && ep != null && ep === anchor.phone
  if (phoneMatch) {
    // Téléphone identique : conflit d'email explicite => ne jamais fusionner.
    if (anchor.email != null && ee != null && ee !== anchor.email) return "review"
    return "match"
  }
  return "none"
}

/** Réservation minimale pour le calcul du « Montant réservé ». */
export interface ReservedBookingRow {
  status: string
  isDemoData: boolean
  totalCents: number
}

/**
 * « Montant réservé » : somme des réservations NON annulées et NON démo.
 * Ne JAMAIS présenter cette valeur comme « CA », « encaissé » ou « dépensé ».
 */
export function sumReservedCents(bookings: ReservedBookingRow[]): number {
  return bookings
    .filter((b) => b.status !== "cancelled" && !b.isDemoData)
    .reduce((sum, b) => sum + (Number(b.totalCents) || 0), 0)
}

/** Paiement minimal pour le calcul de l'encaissé net. */
export interface CollectedPaymentRow {
  status: string
  grossAmountCents: number
  refundedAmountCents: number
}

const COLLECTED_SET = new Set<string>(COLLECTED_STATUSES)

/**
 * « Encaissé net » = somme des paiements réellement encaissés (statuts
 * COLLECTED_STATUSES) diminuée des remboursements agrégés sur CHAQUE paiement.
 * Un paiement = une ligne (unicité provider+externalId en base) : aucun double
 * comptage possible. Les remboursements sont pris depuis `refundedAmountCents`
 * (agrégat de vérité recalculé par le module remboursements), jamais re-sommés
 * depuis la table refunds pour éviter tout double comptage.
 */
export function sumCollectedNetCents(payments: CollectedPaymentRow[]): number {
  let net = 0
  for (const p of payments) {
    if (COLLECTED_SET.has(p.status)) {
      net += (Number(p.grossAmountCents) || 0) - (Number(p.refundedAmountCents) || 0)
    }
  }
  return net
}

/** Véhicule connu, reconstruit depuis les snapshots (jamais une table dédiée). */
export interface KnownVehicle {
  type: string | null
  brand: string | null
  model: string | null
  plate: string | null
  /** Dernière date connue (YYYY-MM-DD) où ce véhicule est apparu. */
  lastDate: string | null
}

/** Libellé lisible d'un véhicule (marque/modèle, sinon type). */
export function vehicleLabel(v: KnownVehicle): string {
  const brandModel = [v.brand, v.model].map((s) => (s ?? "").trim()).filter(Boolean).join(" ")
  return brandModel || (v.type ?? "").trim() || "Véhicule"
}

export type VehicleIdentity = Pick<KnownVehicle, "plate" | "brand" | "model" | "type">

const plateOf = (v: VehicleIdentity) => (v.plate ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase()
const compactName = (s: string) => s.replace(/\s+/g, "").toLowerCase()
const nameOf = (v: VehicleIdentity) => compactName(`${v.brand ?? ""}${v.model ?? ""}`)

/** Clé d'une saisie : immatriculation, sinon marque+modèle (sans casse ni espaces), sinon type. */
function vehicleKey(v: VehicleIdentity): string {
  const plate = plateOf(v)
  if (plate) return `plate:${plate}`
  const name = nameOf(v)
  return name ? `id:${name}` : `type:${compactName(v.type ?? "")}`
}

/** Clé finale : une saisie sans plaque rejoint le seul véhicule immatriculé de même marque et modèle. */
function vehicleKeyResolver(list: VehicleIdentity[]): (v: VehicleIdentity) => string {
  const platesByName = new Map<string, Set<string>>()
  for (const v of list) {
    const name = nameOf(v)
    if (!name || !plateOf(v)) continue
    platesByName.set(name, (platesByName.get(name) ?? new Set<string>()).add(vehicleKey(v)))
  }
  return (v) => {
    const plates = plateOf(v) ? undefined : platesByName.get(nameOf(v))
    return plates?.size === 1 ? [...plates][0] : vehicleKey(v)
  }
}

function groupVehicles(list: KnownVehicle[]) {
  const keyOf = vehicleKeyResolver(list)
  const map = new Map<string, KnownVehicle>()
  for (const v of list) {
    // Une entrée totalement vide n'apporte rien : on l'ignore.
    if (!v.plate && !v.brand && !v.model && !v.type) continue
    const key = keyOf(v)
    const existing = map.get(key)
    if (!existing) {
      map.set(key, { ...v })
      continue
    }
    // Marque et modèle viennent toujours de la même saisie (jamais « Range Rover SV SV »).
    if (nameOf(v).length > nameOf(existing).length) {
      existing.brand = v.brand
      existing.model = v.model
    }
    existing.type = existing.type ?? v.type
    existing.plate = existing.plate ?? v.plate
    if (v.lastDate && (!existing.lastDate || v.lastDate > existing.lastDate)) {
      existing.lastDate = v.lastDate
    }
  }
  const groups = [...map].map(([key, vehicle]) => ({ key, vehicle }))
  groups.sort((a, b) => (b.vehicle.lastDate ?? "").localeCompare(a.vehicle.lastDate ?? ""))
  return { keyOf, groups }
}

/**
 * Déduplique l'AFFICHAGE des véhicules quand il s'agit manifestement du même
 * véhicule (immatriculation identique, sinon marque et modèle identiques).
 * Conserve la date la plus récente et complète les champs manquants.
 */
export function dedupeVehicles(list: KnownVehicle[]): KnownVehicle[] {
  return groupVehicles(list).groups.map((g) => g.vehicle)
}

/**
 * L160 — véhicules regroupés, chacun avec ses visites (la plus récente d'abord) :
 * prestations terminées, ou avec compte rendu / photos ; jamais les annulées.
 */
export function vehiclesWithVisits<V extends { bookingId: number; day: string; note: string; photos: readonly unknown[] }>(
  list: KnownVehicle[],
  sources: { vehicle: VehicleIdentity; status: string; visit: V }[],
): (KnownVehicle & { visits: V[] })[] {
  const { keyOf, groups } = groupVehicles(list)
  const byKey = new Map<string, Map<number, V>>()
  for (const { vehicle, status, visit } of sources) {
    if (status === "cancelled") continue
    if (status !== "completed" && !visit.photos.length && !visit.note) continue
    const key = keyOf(vehicle)
    byKey.set(key, (byKey.get(key) ?? new Map<number, V>()).set(visit.bookingId, visit))
  }
  return groups.map(({ key, vehicle }) => ({
    ...vehicle,
    visits: [...(byKey.get(key)?.values() ?? [])].sort((a, b) => b.day.localeCompare(a.day)),
  }))
}

/** Nombre de jours entiers écoulés depuis une date (YYYY-MM-DD), ou null. */
export function daysSince(date: string | null, now: Date = new Date()): number | null {
  if (!date) return null
  const then = new Date(`${date.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(then.getTime())) return null
  const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00`)
  const diff = Math.round((today.getTime() - then.getTime()) / 86_400_000)
  return diff >= 0 ? diff : 0
}

/* ------------------------------------------------------------------------- */
/*  L106 — retrouver un client plus vite                                      */
/* ------------------------------------------------------------------------- */

/** Minuscules, sans accents ni espaces superflus. */
export function normalizeSearchText(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim()
}

/** Chiffres seuls ; un numéro international français (+33 / 0033) est ramené à 0X. */
function searchPhoneDigits(value: string | null | undefined): string {
  const raw = (value ?? "").trim()
  let digits = raw.replace(/\D/g, "")
  if (raw.startsWith("+33")) digits = `0${digits.slice(2)}`
  else if (digits.startsWith("0033")) digits = `0${digits.slice(4)}`
  return digits
}

const compact = (value: string) => value.replace(/[^a-z0-9]/g, "")

/**
 * Le client correspond-il à la recherche ? Nom, e-mail, véhicules et plaques sans
 * accents (tirets et espaces ignorés pour une plaque) ; téléphone comparé chiffre
 * à chiffre, 06… et +33 6… équivalents.
 */
export function clientMatchesQuery(
  client: { name: string; email?: string | null; phone?: string | null; vehicles?: readonly string[] | null },
  query: string,
): boolean {
  const q = normalizeSearchText(query)
  if (!q) return true
  const haystack = normalizeSearchText([client.name, client.email ?? "", ...(client.vehicles ?? [])].join(" "))
  if (haystack.includes(q)) return true
  const cq = compact(q)
  if (cq.length >= 3 && compact(haystack).includes(cq)) return true
  const dq = searchPhoneDigits(query)
  // Une recherche de numéro ne contient que des chiffres et séparateurs.
  if (dq.length >= 3 && /^[\d\s.+()-]+$/.test(query.trim())) {
    return searchPhoneDigits(client.phone).includes(dq)
  }
  return false
}
