import "server-only"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings, companyMembers, pushDeliveries, pushSubscriptions } from "@/lib/db/schema"
import { normalizeDisabledTypes, type PushEventType, type SubscriptionInput } from "@/lib/push/types"

/**
 * L123 — accès base des notifications. Chaque requête filtre par `companyId`
 * (fourni par le serveur, jamais par le navigateur) ; les actions d'un appareil
 * filtrent en plus par utilisateur.
 */

export type PushRecipient = {
  id: number
  userId: string
  endpoint: string
  p256dh: string
  auth: string
  disabledTypes: PushEventType[]
}

/** Table absente (migration L123 pas encore appliquée). */
export function isMissingPushTable(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return (e?.code ?? e?.cause?.code) === "42P01"
}

export async function isCompanyMember(companyId: number, userId: string): Promise<boolean> {
  const rows = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
    .limit(1)
  return rows.length > 0
}

/** L93 : un membre retiré ne reçoit plus les notifications de CE tenant (table absente : rien à faire). */
export async function removeUserSubscriptions(companyId: number, userId: string): Promise<void> {
  try {
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.companyId, companyId), eq(pushSubscriptions.userId, userId)))
  } catch (err) {
    if (!isMissingPushTable(err)) throw err
  }
}

export async function saveSubscription(input: {
  companyId: number
  userId: string
  sub: SubscriptionInput
  disabledTypes: PushEventType[]
}): Promise<void> {
  const now = new Date()
  await db
    .insert(pushSubscriptions)
    .values({
      companyId: input.companyId,
      userId: input.userId,
      endpoint: input.sub.endpoint,
      p256dh: input.sub.p256dh,
      auth: input.sub.auth,
      disabledTypes: input.disabledTypes,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [pushSubscriptions.companyId, pushSubscriptions.endpoint],
      set: {
        userId: input.userId,
        p256dh: input.sub.p256dh,
        auth: input.sub.auth,
        disabledTypes: input.disabledTypes,
        updatedAt: now,
      },
    })
}

type DeviceKey = { companyId: number; userId: string; endpoint: string }

function deviceWhere(k: DeviceKey) {
  return and(
    eq(pushSubscriptions.companyId, k.companyId),
    eq(pushSubscriptions.userId, k.userId),
    eq(pushSubscriptions.endpoint, k.endpoint),
  )
}

export async function getSubscription(k: DeviceKey): Promise<{ disabledTypes: PushEventType[] } | null> {
  const [row] = await db
    .select({ disabledTypes: pushSubscriptions.disabledTypes })
    .from(pushSubscriptions)
    .where(deviceWhere(k))
    .limit(1)
  return row ? { disabledTypes: normalizeDisabledTypes(row.disabledTypes) } : null
}

export async function updateSubscriptionTypes(k: DeviceKey & { disabledTypes: PushEventType[] }): Promise<boolean> {
  const rows = await db
    .update(pushSubscriptions)
    .set({ disabledTypes: k.disabledTypes, updatedAt: new Date() })
    .where(deviceWhere(k))
    .returning({ id: pushSubscriptions.id })
  return rows.length > 0
}

export async function deleteSubscription(k: DeviceKey): Promise<boolean> {
  const rows = await db.delete(pushSubscriptions).where(deviceWhere(k)).returning({ id: pushSubscriptions.id })
  return rows.length > 0
}

/** Appareils de l'entreprise dont l'utilisateur est ENCORE membre. */
export async function listRecipients(companyId: number): Promise<PushRecipient[]> {
  const subs = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      disabledTypes: pushSubscriptions.disabledTypes,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.companyId, companyId))
  if (subs.length === 0) return []
  const members = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(eq(companyMembers.companyId, companyId))
  const memberIds = new Set(members.map((m) => m.userId))
  return subs
    .filter((s) => memberIds.has(s.userId))
    .map((s) => ({ ...s, disabledTypes: normalizeDisabledTypes(s.disabledTypes) }))
}

/**
 * L110 — appareils d'UNE personne dans l'entreprise, seulement si elle en est
 * encore membre (le conseil du jour ne part jamais sur l'appareil d'un autre).
 */
export async function listUserRecipients(companyId: number, userId: string): Promise<PushRecipient[]> {
  if (!(await isCompanyMember(companyId, userId))) return []
  const subs = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      disabledTypes: pushSubscriptions.disabledTypes,
    })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.companyId, companyId), eq(pushSubscriptions.userId, userId)))
  return subs.map((s) => ({ ...s, disabledTypes: normalizeDisabledTypes(s.disabledTypes) }))
}

/** L156 — appareils des seuls OWNER / ADMIN actuels de l'entreprise. */
export async function listManagerRecipients(companyId: number): Promise<PushRecipient[]> {
  const members = await db
    .select({ userId: companyMembers.userId, role: companyMembers.role })
    .from(companyMembers)
    .where(eq(companyMembers.companyId, companyId))
  const managers = new Set(members.filter((m) => m.role === "OWNER" || m.role === "ADMIN").map((m) => m.userId))
  if (managers.size === 0) return []
  return (await listRecipients(companyId)).filter((r) => managers.has(r.userId))
}

export async function removeSubscriptionById(companyId: number, id: number): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.companyId, companyId), eq(pushSubscriptions.id, id)))
}

/** Réserve l'événement : seul le premier appel gagne (unique companyId + eventKey). */
export async function claimDelivery(companyId: number, eventKey: string): Promise<boolean> {
  const rows = await db
    .insert(pushDeliveries)
    .values({ companyId, eventKey, createdAt: new Date() })
    .onConflictDoNothing({ target: [pushDeliveries.companyId, pushDeliveries.eventKey] })
    .returning({ id: pushDeliveries.id })
  return rows.length > 0
}

export async function hasDelivery(companyId: number, eventKey: string): Promise<boolean> {
  const rows = await db
    .select({ id: pushDeliveries.id })
    .from(pushDeliveries)
    .where(and(eq(pushDeliveries.companyId, companyId), eq(pushDeliveries.eventKey, eventKey)))
    .limit(1)
  return rows.length > 0
}

/** Date et heure du rendez-vous (seules données affichées). */
export async function loadBookingSlot(
  companyId: number,
  bookingId: number,
): Promise<{ date: string; startTime: string } | null> {
  const [row] = await db
    .select({ date: bookings.date, startTime: bookings.startTime })
    .from(bookings)
    .where(and(eq(bookings.companyId, companyId), eq(bookings.id, bookingId)))
    .limit(1)
  return row ? { date: String(row.date), startTime: row.startTime } : null
}
