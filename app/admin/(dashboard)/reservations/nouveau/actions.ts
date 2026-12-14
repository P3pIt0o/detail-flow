"use server"

/**
 * L103 — Actions serveur de l'écran « Nouveau RDV » (admin), reprises de GroomFlow (L112).
 * `companyId` vient UNIQUEMENT de `requireCompanyMember()` ; la saisie n'en contient pas et n'est jamais crue :
 * client, gabarit, prestation et options sont re-vérifiés dans l'entreprise par `lib/booking/admin-booking.ts`.
 * Aucun acompte, aucun code promo, aucun paiement en ligne.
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
import { getLocationConfig, setBookingLocationType } from "@/lib/booking/location"
import { toPublicLocation } from "@/lib/booking/location-shared"
import {
  BLOCKING_STATUSES,
  countVehiclesForDate,
  getBusinessHours,
  getOptions,
  getServices,
  getSettings,
  getTimeOff,
  getVehicleTypes,
} from "@/lib/booking/queries"
import { loadPromotionData, setBookingPromotionSnapshot } from "@/lib/booking/promotions-store"
import { getExternalBusyForDate } from "@/lib/calendar-sync/store"
import { getTeamContext } from "@/lib/team/staff"
import { attachStaff, pickStaff, pickStaffForManager } from "@/lib/team/staff-assignment"
import { sendBookingCreatedEmails } from "@/lib/email/notifications"
import { getBookingsBetween } from "@/lib/admin/queries"
import { zonedNow } from "@/lib/admin/agenda"
import { computeAgendaDays, shortestDurationMin } from "@/lib/admin/agenda-slots"
import {
  CLIENT_LIMIT,
  createAdminBooking,
  isValidIsoDate,
  prepareAdminBooking,
  type AdminBookingDeps,
  type AdminBookingPreview,
  type CreateAdminBookingResult,
} from "@/lib/booking/admin-booking"
import type { Tenant } from "@/lib/tenant"

/** Saisie du formulaire (sans entreprise : elle vient de la session). */
export type NewBookingFormInput = {
  client: { id: number } | { name: string; phone: string; email: string }
  vehicle: { vehicleTypeId: number; brand: string; model: string }
  serviceId: number
  optionIds: number[]
  date: string
  startTime: string
  atWorkshop: boolean
  address: string
  notes: string
  sendEmail: boolean
  confirmWarnings: boolean
}

const INACTIVE = "Votre compte n'est pas actif : réglez votre abonnement pour créer un RDV."

/** `db` ou la transaction en cours : les deux contrôles ci-dessous sont refaits sous verrou dans `save`. */
type Exec = Pick<typeof db, "select">

async function duplicateOf(run: Exec, cid: number, phone: string, email: string | null) {
  const p = normalizePhone(phone)
  const e = normalizeEmail(email)
  const rows = await run.select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email }).from(clients).where(eq(clients.companyId, cid))
  const found = rows.find((c) => (p && normalizePhone(c.phone) === p) || (e && normalizeEmail(c.email) === e))
  return found ? { id: found.id, name: found.name } : null
}

async function clientLimitOk(run: Exec, cid: number) {
  const [n] = await run.select({ n: count() }).from(clients).where(eq(clients.companyId, cid))
  return canCreateWithinLimit(cid, "maxCustomers", n?.n ?? 0)
}

/** Même format que la réservation en ligne (« DF-20260115-4821 »). */
const generateReference = (date: string) => `DF-${date.replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`

async function context(): Promise<{ companyId: number; deps: AdminBookingDeps } | null> {
  const { tenant } = await requireCompanyMember()
  if (tenant.status === "SUSPENDED" || tenant.status === "ARCHIVED") return null
  return { companyId: tenant.id, deps: buildDeps(tenant) }
}

function buildDeps(tenant: Tenant): AdminBookingDeps {
  let settings: ReturnType<typeof getSettings> | null = null
  const loadSettings = () => (settings ??= getSettings(tenant.id))

  return {
    async findClient(cid, clientId) {
      const [c] = await db
        .select({ id: clients.id, name: clients.name, phone: clients.phone, email: clients.email, address: clients.address })
        .from(clients)
        .where(and(eq(clients.id, clientId), eq(clients.companyId, cid)))
        .limit(1)
      return c ?? null
    },
    findDuplicateClient: (cid, phone, email) => duplicateOf(db, cid, phone, email),
    canAddClient: (cid) => clientLimitOk(db, cid),
    async catalog(cid) {
      const [g, s, o] = await Promise.all([getVehicleTypes(cid), getServices(cid), getOptions(cid)])
      return { gabaritIds: g.map((x) => x.id), serviceIds: s.map((x) => x.id), optionIds: o.map((x) => x.id) }
    },
    location: async (cid) => toPublicLocation(await getLocationConfig(cid)),
    travel: async (_cid, address) => computeTravel(address, await loadSettings()),
    // buildQuote lit le catalogue de l'entreprise de la requête (même résolution que requireCompanyMember, comme la
    // modification d'un RDV). Les identifiants sont d'abord vérifiés dans le catalogue de `cid` (`catalog`), et toute
    // ligne ignorée par le moteur est refusée : un prix d'une autre entreprise ne peut pas être retenu.
    quote: async (_cid, selections, travel) => buildQuote(selections, await loadSettings(), travel, null, tenant),
    promotions: () => loadPromotionData(tenant),
    async schedule(cid, date, slot) {
      // L94 : en mode équipe, « chevauche » n'est signalé que si aucun collaborateur compétent n'est libre
      // (contrôle strict : un absent ou un hors horaires ne compte pas).
      const team = await getTeamContext(cid)
      const someoneFree = team != null && (await pickStaff(db, { companyId: cid, staff: team, date, ...slot })) != null
      const [s, hours, timeOff, active, external, bookedCount] = await Promise.all([
        loadSettings(),
        getBusinessHours(cid),
        getTimeOff(cid),
        db
          .select({ startTime: bookings.startTime, endTime: bookings.endTime, customerName: bookings.customerName })
          .from(bookings)
          .where(and(eq(bookings.companyId, cid), eq(bookings.date, date), inArray(bookings.status, BLOCKING_STATUSES))),
        getExternalBusyForDate(cid, date),
        countVehiclesForDate(date, cid),
      ])
      return { hours, timeOff, active: someoneFree ? [] : active, external, bookedCount, bufferMin: s.bufferMin, maxPerDay: s.maxVehiclesPerDay }
    },
    async save(cid, d) {
      const team = await getTeamContext(cid) // L94 : lu avant la transaction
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

        let reference = generateReference(d.date)
        for (let i = 0; i < 5; i++) {
          const taken = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.reference, reference)).limit(1)
          if (!taken.length) break
          reference = generateReference(d.date)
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

        if (d.promotion) await setBookingPromotionSnapshot(tx, cid, b.id, d.promotion.discountCents, d.promotion.snapshot)

        const it = d.item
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
            priceCents: it.priceCents,
            durationMin: it.durationMin,
          })
          .returning({ id: bookingItems.id })
        if (it.options.length) {
          await tx.insert(bookingItemOptions).values(it.options.map((o) => ({ bookingItemId: item.id, ...o })))
        }
        // L94 : mode équipe → premier collaborateur libre et compétent, sous le verrou entreprise + date pris plus haut.
        // Aucun libre : le RDV (déjà confirmé par le gérant malgré l'avertissement) reste sans attribution.
        if (team) {
          const startMin = Number(d.startTime.slice(0, 2)) * 60 + Number(d.startTime.slice(3, 5))
          const staffId = await pickStaffForManager(tx, {
            companyId: cid,
            staff: team,
            date: d.date,
            startMin,
            durationMin: d.totalDurationMin,
            serviceIds: [it.serviceId].filter((x): x is number => x != null),
            excludeBookingId: b.id,
          })
          if (staffId != null) await attachStaff(tx, { companyId: cid, bookingId: b.id, staffId, date: d.date, startTime: d.startTime, endTime: d.endTime })
        }
        return b
      })
      if ("error" in saved) return saved
      // Après la transaction ; ne jette jamais (lib/booking/location.ts) : le RDV est déjà enregistré.
      await setBookingLocationType(saved.id, d.atWorkshop ? "workshop" : "client")
      return saved
    },
    // Confirmation au client (et copie au pro, comme une réservation en ligne). Ne jette jamais.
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
    console.log("[l103] previewNewBooking:", e instanceof Error ? e.message : e)
    return { ok: false, error: "Le prix n'a pas pu être calculé : réessayez dans un instant." }
  }
}

/**
 * Créneaux libres du jour choisi (lecture seule), mêmes règles et même durée (plus courte prestation active) que
 * l'agenda. Date du navigateur validée avant toute requête ; `null` = lecture impossible.
 */
export async function freeSlotsAction(date: string): Promise<string[] | null> {
  const { tenant } = await requireCompanyMember()
  if (!isValidIsoDate(date)) return null
  const cid = tenant.id
  try {
    const tz = tenant.timezone || "Europe/Paris"
    const team = await getTeamContext(cid)
    const [settings, hours, timeOff, services, dayBookings, external] = await Promise.all([
      getSettings(cid),
      getBusinessHours(cid),
      getTimeOff(cid),
      getServices(cid),
      team ? getBookingsBetween(date, date, cid, { staffId: null }) : getBookingsBetween(date, date, cid),
      getExternalBusyForDate(cid, date),
    ])
    const days = computeAgendaDays({
      dates: [date],
      durationMin: shortestDurationMin(services),
      settings,
      hours,
      timeOff,
      bookings: dayBookings,
      team: team ? { staff: team } : undefined,
      external: () => external,
      today: zonedNow(tz).date,
      notice: zonedNow(tz, new Date(Date.now() + settings.minNoticeHours * 3_600_000)),
    })
    return days[date].slots
  } catch (e) {
    console.log("[l103] freeSlots:", e instanceof Error ? e.message : e)
    return null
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
    console.log("[l103] createNewBooking:", e instanceof Error ? e.message : e)
    return { ok: false, error: "Le RDV n'a pas été enregistré : réessayez dans un instant." }
  }
}
