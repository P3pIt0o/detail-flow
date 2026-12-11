"use server"

/**
 * L104 — Actions serveur de l'écran « Nouveau RDV » (admin).
 * `companyId` vient UNIQUEMENT de `requireCompanyMember()` ; la saisie n'en contient pas et n'est jamais crue :
 * client, gabarits, prestations et options sont re-vérifiés dans l'entreprise par `lib/booking/admin-booking.ts`.
 * Aucun acompte, aucun paiement en ligne, aucun appel Stripe.
 */

import { randomBytes } from "crypto"
import { revalidatePath } from "next/cache"
import { and, count, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItemOptions, bookingItems, bookings, clients } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"
import { canCreateWithinLimit } from "@/lib/licensing/enforce"
import { buildQuote } from "@/lib/booking/pricing"
import { computeTravel } from "@/lib/booking/travel"
import { getAvailability } from "@/lib/booking/availability"
import { getCompanyTimezone, getExternalBusyForDate } from "@/lib/calendar-sync/store"
import { todayIn } from "@/lib/admin/last-service"
import { getLocationConfig, setBookingLocationType } from "@/lib/booking/location"
import { toPublicLocation } from "@/lib/booking/location-shared"
import { BLOCKING_STATUSES, countVehiclesForDate, getBusinessHours, getSettings, getTimeOff, getVehicleTypes } from "@/lib/booking/queries"
import { sendBookingCreatedEmails } from "@/lib/email/notifications"
import { buildDayAgenda, type DayAgendaLine } from "@/lib/admin/day-agenda"
import {
  CLIENT_LIMIT,
  createAdminBooking,
  isValidIsoDate,
  prepareAdminBooking,
  requestTenantIs,
  type AdminBookingDeps,
  type AdminBookingPreview,
  type CreateAdminBookingResult,
  type DuplicateClient,
} from "@/lib/booking/admin-booking"

/** Saisie du formulaire (sans entreprise : elle vient de la session). */
export type NewBookingFormInput = {
  client: { id: number } | { bookingId: number } | { name: string; phone: string; email: string }
  locationType: "client" | "workshop"
  lines: { vehicleTypeId: number; serviceId: number; optionIds: number[]; brand: string; model: string; plate?: string }[]
  date: string
  startTime: string
  address: string
  notes?: string
  sendEmail: boolean
  confirmWarnings: boolean
  /** Ce que l'écran affichait au moment de la validation. */
  expectedTotalCents?: number
  confirmedWarnings?: string[]
}

const INACTIVE = "Votre compte n'est pas actif : réglez votre abonnement pour créer un RDV."
const MISMATCH = "Session invalide : rechargez la page."

/** `db` ou la transaction en cours : les deux contrôles ci-dessous sont refaits sous verrou dans `save`. */
type Exec = Pick<typeof db, "select">

/** Même fiche si l'e-mail OU le téléphone normalisé correspond (fiches de CETTE entreprise seulement). */
async function duplicateOf(run: Exec, cid: number, phone: string, email: string | null): Promise<DuplicateClient | null> {
  const rows = await run
    .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email })
    .from(clients)
    .where(eq(clients.companyId, cid))
  const e = normalizeEmail(email)
  const p = normalizePhone(phone)
  if (!e && !p) return null
  return rows.find((c) => (e && normalizeEmail(c.email) === e) || (p && normalizePhone(c.phone) === p)) ?? null
}

async function clientLimitOk(run: Exec, cid: number) {
  const [n] = await run.select({ n: count() }).from(clients).where(eq(clients.companyId, cid))
  return canCreateWithinLimit(cid, "maxCustomers", n?.n ?? 0)
}

async function context(): Promise<{ companyId: number; deps: AdminBookingDeps } | null> {
  const { tenant } = await requireCompanyMember()
  const status = String(tenant.status ?? "").toUpperCase()
  if (status === "SUSPENDED" || status === "ARCHIVED") return null
  return { companyId: tenant.id, deps: buildDeps(tenant.id) }
}

function buildDeps(companyId: number): AdminBookingDeps {
  let settings: ReturnType<typeof getSettings> | null = null
  const loadSettings = () => (settings ??= getSettings(companyId))

  return {
    async findClient(cid, clientId) {
      const [c] = await db
        .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, address: clients.address })
        .from(clients)
        .where(and(eq(clients.id, clientId), eq(clients.companyId, cid)))
        .limit(1)
      return c ?? null
    },
    async findBookingClient(cid, bookingId) {
      const [b] = await db
        .select({ name: bookings.customerName, phone: bookings.customerPhone, email: bookings.customerEmail, address: bookings.address })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, cid)))
        .limit(1)
      return b ?? null
    },
    findDuplicateClient: (cid, phone, email) => duplicateOf(db, cid, phone, email),
    canAddClient: (cid) => clientLimitOk(db, cid),
    async listGabarits(cid) {
      const rows = await getVehicleTypes(cid)
      return rows.map((v) => ({ id: v.id, name: v.name }))
    },
    location: async (cid) => toPublicLocation(await getLocationConfig(cid)),
    travel: async (_cid, address) => computeTravel(address, await loadSettings()),
    quote: async (cid, selections, travel) => {
      // `buildQuote` lit le catalogue de l'entreprise de la requête : elle doit être celle de la session.
      if (!(await requestTenantIs(cid))) throw new Error("tenant mismatch")
      return buildQuote(selections, await loadSettings(), travel)
    },
    async schedule(cid, date) {
      const [s, hours, timeOff, active, bookedCount, external, timeZone] = await Promise.all([
        loadSettings(),
        getBusinessHours(cid),
        getTimeOff(cid),
        db
          .select({ startTime: bookings.startTime, endTime: bookings.endTime, customerName: bookings.customerName })
          .from(bookings)
          .where(and(eq(bookings.companyId, cid), eq(bookings.date, date), inArray(bookings.status, BLOCKING_STATUSES))),
        countVehiclesForDate(date, cid),
        getExternalBusyForDate(cid, date),
        getCompanyTimezone(cid),
      ])
      const today = todayIn(timeZone)
      return { hours, timeOff, active, bookedCount, external, today, bufferMin: s.bufferMin, maxPerDay: s.maxVehiclesPerDay }
    },
    async save(cid, d) {
      const saved = await db.transaction(async (tx) => {
        if (d.newClient) {
          // Verrou entreprise (pris avant celui de la date, toujours dans cet ordre) : deux créations simultanées
          // ne peuvent ni dédoubler la fiche ni dépasser la limite de la formule.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${cid}, 0)`)
          const dup = await duplicateOf(tx, cid, d.newClient.phone, d.newClient.email)
          if (dup) return { error: `Cette fiche client existe déjà : ${dup.name}. Choisissez sa fiche.` }
          if (!(await clientLimitOk(tx, cid))) return { error: CLIENT_LIMIT }
        }
        // Même verrou entreprise + date que la réservation en ligne.
        const dateKey = Number.parseInt(d.date.replace(/-/g, "").slice(2), 10)
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${cid}, ${dateKey})`)

        if (d.newClient) {
          // Type de client laissé à confirmer (null) : jamais de particulier implicite.
          await tx.insert(clients).values({ companyId: cid, ...d.newClient, updatedAt: new Date() })
        }

        let reference = ""
        for (let i = 0; i < 5; i++) {
          reference = `DF-${d.date.replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`
          const taken = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.reference, reference)).limit(1)
          if (!taken.length) break
        }

        const [b] = await tx
          .insert(bookings)
          .values({
            companyId: cid,
            reference,
            manageToken: randomBytes(24).toString("base64url"),
            customerName: d.customerName,
            customerEmail: d.customerEmail,
            customerPhone: d.customerPhone,
            address: d.travel.address,
            addressLat: d.travel.lat ? String(d.travel.lat) : null,
            addressLng: d.travel.lng ? String(d.travel.lng) : null,
            distanceKm: String(d.travel.distanceKm),
            billedDistanceKm: String(d.travel.billedDistanceKm),
            travelFeeCents: d.travelFeeCents,
            servicesCents: d.servicesCents,
            optionsCents: d.optionsCents,
            subtotalCents: d.subtotalCents,
            discountCents: d.discountCents,
            totalCents: d.totalCents,
            depositCents: d.depositCents,
            date: d.date,
            startTime: d.startTime,
            endTime: d.endTime,
            totalDurationMin: d.totalDurationMin,
            status: d.status,
            notes: d.notes,
          })
          .returning({ id: bookings.id, reference: bookings.reference })

        for (const it of d.items) {
          const [item] = await tx
            .insert(bookingItems)
            .values({
              bookingId: b.id,
              serviceId: it.serviceId,
              serviceName: it.serviceName,
              vehicleTypeId: it.vehicleTypeId,
              vehicleTypeName: it.vehicleTypeName,
              vehicleBrand: it.vehicleBrand,
              vehicleModel: it.vehicleModel,
              vehiclePlate: it.vehiclePlate,
              priceCents: it.priceCents,
              durationMin: it.durationMin,
            })
            .returning({ id: bookingItems.id })
          if (it.options.length) {
            await tx.insert(bookingItemOptions).values(it.options.map((o) => ({ bookingItemId: item.id, ...o })))
          }
        }
        return b
      })
      if ("error" in saved) return saved
      // Après la transaction ; ne jette jamais (lib/booking/location.ts) : le RDV est déjà enregistré.
      await setBookingLocationType(saved.id, d.atWorkshop ? "workshop" : "client")
      return saved
    },
    sendConfirmation: (bookingId) => sendBookingCreatedEmails(bookingId),
  }
}

export async function previewNewBookingAction(
  input: NewBookingFormInput,
): Promise<{ ok: true; preview: AdminBookingPreview } | { ok: false; error: string }> {
  const ctx = await context()
  if (!ctx) return { ok: false, error: INACTIVE }
  try {
    const r = await prepareAdminBooking(ctx.deps, ctx.companyId, input)
    return r.ok ? { ok: true, preview: r.preview } : r
  } catch (e) {
    console.log("[l104] previewNewBooking:", e instanceof Error ? e.message : e)
    return { ok: false, error: "Le prix n'a pas pu être calculé : réessayez dans un instant." }
  }
}

/** RDV déjà prévus le jour choisi (lecture seule). Date du navigateur validée avant toute requête. */
export async function dayAgendaAction(date: string): Promise<{ ok: true; lines: DayAgendaLine[] } | { ok: false }> {
  const { tenant } = await requireCompanyMember()
  if (!isValidIsoDate(date)) return { ok: false }
  try {
    const rows = await db
      .select({
        id: bookings.id,
        startTime: bookings.startTime,
        endTime: bookings.endTime,
        status: bookings.status,
        address: bookings.address,
        customerName: bookings.customerName,
      })
      .from(bookings)
      .where(and(eq(bookings.companyId, tenant.id), eq(bookings.date, date)))
    const ids = rows.map((r) => r.id)
    const items = ids.length
      ? await db
          .select({ bookingId: bookingItems.bookingId, brand: bookingItems.vehicleBrand, model: bookingItems.vehicleModel, type: bookingItems.vehicleTypeName })
          .from(bookingItems)
          .where(inArray(bookingItems.bookingId, ids))
      : []
    const label = (id: number) =>
      items
        .filter((i) => i.bookingId === id)
        .map((i) => [i.brand, i.model].filter(Boolean).join(" ").trim() || i.type)
        .join(", ")
    return { ok: true, lines: buildDayAgenda(rows.map((r) => ({ ...r, vehicleLabel: label(r.id) }))) }
  } catch (e) {
    console.log("[l104] dayAgenda:", e instanceof Error ? e.message : e)
    return { ok: false }
  }
}

/** Heures de début réellement libres (même moteur que la réservation en ligne), pour la grille de boutons. */
export async function freeSlotsAction(
  date: string,
  lines: { vehicleTypeId: number; serviceId: number; optionIds: number[] }[],
): Promise<{ ok: true; slots: string[] } | { ok: false }> {
  const ctx = await context()
  if (!ctx || !isValidIsoDate(date) || !Array.isArray(lines) || lines.length > 30) return { ok: false }
  try {
    if (!(await requestTenantIs(ctx.companyId))) return { ok: false }
    const settings = await getSettings(ctx.companyId)
    const selections = lines.map((l, i) => ({
      uid: `l${i}`,
      serviceId: Number(l.serviceId),
      vehicleTypeId: Number(l.vehicleTypeId),
      optionIds: (Array.isArray(l.optionIds) ? l.optionIds : []).map(Number).filter(Number.isInteger),
    }))
    const quote = selections.length ? await buildQuote(selections, settings, null) : null
    const duration = quote?.totalDurationMin || 60
    const day = await getAvailability(date, duration, Math.max(1, quote?.lines.length ?? 1), undefined, ctx.companyId)
    return { ok: true, slots: day.slots }
  } catch (e) {
    console.log("[l104] freeSlots:", e instanceof Error ? e.message : e)
    return { ok: false }
  }
}

export async function createNewBookingAction(input: NewBookingFormInput): Promise<CreateAdminBookingResult> {
  const ctx = await context()
  if (!ctx) return { ok: false, error: INACTIVE }
  try {
    const r = await createAdminBooking(ctx.deps, ctx.companyId, input)
    if (r.ok) {
      revalidatePath("/admin")
      revalidatePath("/admin/calendrier")
      revalidatePath("/admin/reservations")
      revalidatePath("/admin/clients")
    }
    return r
  } catch (e) {
    console.log("[l104] createNewBooking:", e instanceof Error ? e.message : e)
    return { ok: false, error: e instanceof Error && e.message === "tenant mismatch" ? MISMATCH : "Le RDV n'a pas été enregistré : réessayez dans un instant." }
  }
}
