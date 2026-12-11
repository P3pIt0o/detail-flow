import "server-only"
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings, visitReports } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import { isUndefinedColumnError } from "@/lib/booking/slot-times"
import { MAX_PHOTOS_PER_VISIT, type VisitPhoto } from "@/lib/visits/rules"

/**
 * L105 — compte rendu de fin de visite (interne). SÉCURITÉ : `companyId` est
 * TOUJOURS résolu côté serveur par l'appelant et CHAQUE requête filtre par lui.
 * Sans la migration (table absente) : lectures vides, écritures « indisponibles ».
 */

export type VisitReport = { note: string; photos: VisitPhoto[] }

const asPhotos = (v: unknown): VisitPhoto[] =>
  Array.isArray(v)
    ? v.filter(
        (p): p is VisitPhoto =>
          !!p && typeof p === "object" && typeof (p as VisitPhoto).pathname === "string" && ((p as VisitPhoto).kind === "before" || (p as VisitPhoto).kind === "after"),
      )
    : []

async function tolerant<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (isMissingRelationError(err) || isUndefinedColumnError(err)) return fallback
    throw err
  }
}

/** Réservation de l'entreprise (ou null) : sert à re-vérifier tout identifiant reçu du navigateur. */
export async function ownedBooking(companyId: number, bookingId: number) {
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) return null
  const [row] = await db
    .select({ id: bookings.id, status: bookings.status, isDemo: bookings.isDemoData })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  return row ?? null
}

export async function getVisitReport(companyId: number, bookingId: number): Promise<VisitReport | null> {
  return tolerant(null, async () => {
    const [row] = await db
      .select({ note: visitReports.note, photos: visitReports.photos })
      .from(visitReports)
      .where(and(eq(visitReports.companyId, companyId), eq(visitReports.bookingId, bookingId)))
      .limit(1)
    return row ? { note: row.note, photos: asPhotos(row.photos) } : null
  })
}

/** La table existe (migration appliquée). */
export async function visitReportsReady(): Promise<boolean> {
  return tolerant(false, async () => {
    await db.select({ id: visitReports.id }).from(visitReports).limit(1)
    return true
  })
}

export async function saveVisitNote(companyId: number, bookingId: number, note: string): Promise<boolean> {
  return tolerant(false, async () => {
    await db
      .insert(visitReports)
      .values({ companyId, bookingId, note })
      .onConflictDoUpdate({
        target: [visitReports.companyId, visitReports.bookingId],
        set: { note, updatedAt: new Date() },
      })
    return true
  })
}

/** Ajoute une photo (sans doublon, au plus MAX_PHOTOS_PER_VISIT). true si elle est enregistrée. */
export async function addVisitPhoto(companyId: number, bookingId: number, photo: VisitPhoto): Promise<boolean> {
  return tolerant(false, async () => {
    const one = JSON.stringify([photo])
    const [row] = await db
      .insert(visitReports)
      .values({ companyId, bookingId, photos: [photo] })
      .onConflictDoUpdate({
        target: [visitReports.companyId, visitReports.bookingId],
        set: {
          photos: sql`case
            when ${visitReports.photos} @> ${one}::jsonb then ${visitReports.photos}
            when jsonb_array_length(${visitReports.photos}) >= ${MAX_PHOTOS_PER_VISIT} then ${visitReports.photos}
            else ${visitReports.photos} || ${one}::jsonb end`,
          updatedAt: new Date(),
        },
      })
      .returning({ photos: visitReports.photos })
    return asPhotos(row?.photos).some((p) => p.pathname === photo.pathname)
  })
}

/** Retire une photo de la visite ; true seulement si elle appartenait à CETTE entreprise et réservation. */
export async function removeVisitPhoto(companyId: number, bookingId: number, pathname: string): Promise<boolean> {
  return tolerant(false, async () => {
    const match = JSON.stringify([{ pathname }])
    const rows = await db
      .update(visitReports)
      .set({
        photos: sql`(select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(${visitReports.photos}) e where e->>'pathname' <> ${pathname})`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(visitReports.companyId, companyId),
          eq(visitReports.bookingId, bookingId),
          sql`${visitReports.photos} @> ${match}::jsonb`,
        ),
      )
      .returning({ id: visitReports.id })
    return rows.length > 0
  })
}

/** La photo appartient à une visite de CETTE entreprise. */
export async function hasVisitPhoto(companyId: number, pathname: string): Promise<boolean> {
  return tolerant(false, async () => {
    const match = JSON.stringify([{ pathname }])
    const rows = await db
      .select({ id: visitReports.id })
      .from(visitReports)
      .where(and(eq(visitReports.companyId, companyId), sql`${visitReports.photos} @> ${match}::jsonb`))
      .limit(1)
    return rows.length > 0
  })
}

/** Durée du verrou d'encaissement (au-delà, un verrou abandonné est repris). */
export const PAYMENT_LOCK_SECONDS = 120

/**
 * Prend le verrou d'encaissement de la visite en UNE requête atomique (insertion ou mise
 * à jour conditionnelle). "busy" : un autre encaissement est en cours ; "unavailable" :
 * migration absente (l'encaissement passe alors par la facture).
 */
export async function claimPayment(companyId: number, bookingId: number): Promise<"ok" | "busy" | "unavailable"> {
  return tolerant("unavailable" as const, async () => {
    const rows = await db
      .insert(visitReports)
      .values({ companyId, bookingId, payingAt: sql`now()` })
      .onConflictDoUpdate({
        target: [visitReports.companyId, visitReports.bookingId],
        set: { payingAt: sql`now()` },
        setWhere: sql`${visitReports.payingAt} is null or ${visitReports.payingAt} < now() - make_interval(secs => ${PAYMENT_LOCK_SECONDS})`,
      })
      .returning({ id: visitReports.id })
    return rows.length > 0 ? ("ok" as const) : ("busy" as const)
  })
}

export async function releasePayment(companyId: number, bookingId: number): Promise<void> {
  await tolerant(undefined, async () => {
    await db
      .update(visitReports)
      .set({ payingAt: null })
      .where(and(eq(visitReports.companyId, companyId), eq(visitReports.bookingId, bookingId)))
  })
}

/** Première photo « avant » de chaque visite (marqueurs de la tournée). */
export async function beforePhotosFor(companyId: number, bookingIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (!bookingIds.length) return out
  return tolerant(out, async () => {
    const rows = await db
      .select({ bookingId: visitReports.bookingId, photos: visitReports.photos })
      .from(visitReports)
      .where(and(eq(visitReports.companyId, companyId), inArray(visitReports.bookingId, bookingIds)))
    for (const r of rows) {
      const before = asPhotos(r.photos).find((p) => p.kind === "before")
      if (before) out.set(r.bookingId, before.pathname)
    }
    return out
  })
}

/** Tous les fichiers de visite de l'entreprise (suppression complète de l'entreprise). */
export async function collectVisitPhotoPathnames(companyId: number): Promise<string[]> {
  return tolerant([] as string[], async () => {
    const rows = await db
      .select({ photos: visitReports.photos })
      .from(visitReports)
      .where(eq(visitReports.companyId, companyId))
    return rows.flatMap((r) => asPhotos(r.photos).map((p) => p.pathname))
  })
}

/** L160 — comptes rendus de plusieurs visites de CETTE entreprise (fiche client). */
export async function visitReportsFor(companyId: number, bookingIds: number[]): Promise<Map<number, VisitReport>> {
  const out = new Map<number, VisitReport>()
  if (!bookingIds.length) return out
  return tolerant(out, async () => {
    const rows = await db
      .select({ bookingId: visitReports.bookingId, note: visitReports.note, photos: visitReports.photos })
      .from(visitReports)
      .where(and(eq(visitReports.companyId, companyId), inArray(visitReports.bookingId, bookingIds)))
    for (const r of rows) out.set(r.bookingId, { note: r.note, photos: asPhotos(r.photos) })
    return out
  })
}

/*
 * L160 — envoi au client. Les deux colonnes sont lues/écrites en SQL ciblé, hors schéma
 * Drizzle : sans la migration, les réglages et comptes rendus existants continuent de
 * fonctionner et RIEN n'est partagé.
 */
const rowsOf = <T>(res: unknown) => ((res as { rows?: T[] }).rows ?? []) as T[]

/** La migration L160 est appliquée. */
export async function visitShareReady(): Promise<boolean> {
  return tolerant(false, async () => {
    await db.execute(sql`select v.send_to_client, s.visit_photos_send_default from visit_reports v, settings s limit 0`)
    return true
  })
}

/** Choix enregistré pour la visite ; null : aucun choix (rien n'est envoyé). */
export async function getVisitShareChoice(companyId: number, bookingId: number): Promise<boolean | null> {
  return tolerant(null, async () => {
    const res = await db.execute(
      sql`select send_to_client as send from visit_reports where "companyId" = ${companyId} and "bookingId" = ${bookingId} limit 1`,
    )
    return rowsOf<{ send: boolean | null }>(res)[0]?.send ?? null
  })
}

/** L'appelant a déjà vérifié que la réservation appartient à l'entreprise. */
export async function setVisitShareChoice(companyId: number, bookingId: number, send: boolean): Promise<boolean> {
  return tolerant(false, async () => {
    await db.execute(sql`
      insert into visit_reports ("companyId", "bookingId", send_to_client) values (${companyId}, ${bookingId}, ${send})
      on conflict ("companyId", "bookingId") do update set send_to_client = excluded.send_to_client, updated_at = now()`)
    return true
  })
}

export async function getShareDefault(companyId: number): Promise<boolean> {
  return tolerant(false, async () => {
    const res = await db.execute(sql`select visit_photos_send_default as send from settings where "companyId" = ${companyId} limit 1`)
    return rowsOf<{ send: boolean }>(res)[0]?.send === true
  })
}

export async function setShareDefault(companyId: number, send: boolean): Promise<boolean> {
  return tolerant(false, async () => {
    await db.execute(sql`update settings set visit_photos_send_default = ${send} where "companyId" = ${companyId}`)
    return true
  })
}

/**
 * Photos visibles par le client : visite TERMINÉE de l'entreprise, hors démonstration,
 * envoi explicitement activé. Sinon liste vide.
 */
export async function sharedVisitPhotos(companyId: number, bookingId: number): Promise<VisitPhoto[]> {
  return tolerant([] as VisitPhoto[], async () => {
    const res = await db.execute(sql`
      select v.photos from visit_reports v
      join bookings b on b.id = v."bookingId" and b."companyId" = v."companyId"
      where v."companyId" = ${companyId} and v."bookingId" = ${bookingId} and v.send_to_client = true
        and b.status = 'completed' and b."isDemoData" = false
      limit 1`)
    return asPhotos(rowsOf<{ photos: unknown }>(res)[0]?.photos)
  })
}
