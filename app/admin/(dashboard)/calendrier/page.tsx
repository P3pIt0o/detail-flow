import { and, eq, gte, lte } from "drizzle-orm"
import { db } from "@/lib/db"
import { calendarExternalBlocks } from "@/lib/db/schema"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { getBookingsBetween, type StaffScope } from "@/lib/admin/queries"
import { can } from "@/lib/team/permissions"
import { getTeamContext, listStaff, ownAgenda } from "@/lib/team/staff"
import { addDaysIso, addMonthsIso, zonedNow } from "@/lib/admin/agenda"
import { computeAgendaDays, shortestDurationMin } from "@/lib/admin/agenda-slots"
import { buildMyAvailabilityText } from "@/lib/admin/my-availability"
import { getBusinessHours, getServices, getSettings, getTimeOff } from "@/lib/booking/queries"
import { externalBlocksForDay, type BusyBlock } from "@/lib/calendar-sync/ics-parse"
import { AdminCalendar, AgendaProvider } from "@/components/admin/admin-calendar"
import { parseCalendarDate } from "@/lib/admin/today"

export const metadata = { title: "Calendrier" }
export const dynamic = "force-dynamic"

/** Blocages de l'agenda du téléphone (L82) sur la fenêtre ; table absente ou erreur → aucun blocage (comme la réservation). */
async function externalBlocks(companyId: number, from: string, to: string): Promise<BusyBlock[]> {
  try {
    return await db
      .select({ startsAt: calendarExternalBlocks.startsAt, endsAt: calendarExternalBlocks.endsAt, allDay: calendarExternalBlocks.allDay })
      .from(calendarExternalBlocks)
      .where(
        and(
          eq(calendarExternalBlocks.companyId, companyId),
          lte(calendarExternalBlocks.startsAt, new Date(`${addDaysIso(to, 2)}T00:00:00Z`)),
          gte(calendarExternalBlocks.endsAt, new Date(`${addDaysIso(from, -2)}T00:00:00Z`)),
        ),
      )
  } catch {
    return []
  }
}

export default async function CalendrierPage({ searchParams }: { searchParams: Promise<{ date?: string | string[]; collab?: string | string[] }> }) {
  const sp = await searchParams
  const requested = parseCalendarDate(sp.date)
  // L103 : entreprise de la session uniquement ; toutes les lectures ci-dessous filtrent par ce companyId.
  const { tenant, role, user, isSuperAdmin } = await requireCompanyMember(ALL_ROLES)
  const companyId = tenant.id

  // L94 — mode équipe (décidé serveur). Gérant : filtre facultatif `?collab=` (validé dans SES collaborateurs).
  // Collaborateur : TOUJOURS forcé sur son propre profil (`userId` de la session), `?collab=` ignoré.
  const team = await getTeamContext(companyId)
  const staffList = team ? await listStaff(companyId, true) : []
  const isManager = isSuperAdmin || can(role, "team")
  // Fermé par défaut pour le Collaborateur dès qu'un agenda existe, même désactivé.
  const mine = await ownAgenda(companyId, { role, isSuperAdmin, user })
  let scope: StaffScope | undefined
  let activeStaffId: number | null = null
  if (isManager && team) {
    const wanted = Number(Array.isArray(sp.collab) ? sp.collab[0] : sp.collab)
    activeStaffId = staffList.find((s) => s.id === wanted)?.id ?? null
    // Toute l'équipe est lue : le filtre s'applique à l'affichage, l'occupation reste celle de tous.
    scope = { staffId: null }
  } else if (mine) {
    scope = mine === "none" ? "none" : { staffId: mine.id }
  }
  const tz = tenant.timezone || "Europe/Paris"
  const now = zonedNow(tz)

  // On charge une large fenêtre (±3 mois) pour naviguer sans recharger.
  const firstOfMonth = `${now.date.slice(0, 7)}-01`
  const start = addMonthsIso(firstOfMonth, -3)
  const end = addDaysIso(addMonthsIso(firstOfMonth, 4), -1)

  const [bookings, settings, hours, timeOff, services, blocks] = await Promise.all([
    getBookingsBetween(start, end, companyId, scope),
    getSettings(companyId),
    getBusinessHours(companyId),
    getTimeOff(companyId),
    getServices(companyId),
    externalBlocks(companyId, now.date, end),
  ])

  // Créneaux libres d'aujourd'hui à la fin de la fenêtre, avec la plus courte prestation active.
  const durationMin = shortestDurationMin(services)
  const dates: string[] = []
  for (let d = now.date; d <= end; d = addDaysIso(d, 1)) dates.push(d)
  // L94 — le Collaborateur consulte son agenda : ni créneaux « + heure » ni « Mes disponibilités ».
  const ownOnly = Boolean(mine)
  const days = ownOnly
    ? {}
    : computeAgendaDays({
        dates,
        durationMin,
        settings,
        hours,
        timeOff,
        bookings,
        team: team ? { staff: team, only: activeStaffId } : undefined,
        external: (date) => externalBlocksForDay(blocks, date, tz),
        today: now.date,
        notice: zonedNow(tz, new Date(Date.now() + settings.minNoticeHours * 3_600_000)),
      })
  // Hors de la fenêtre chargée, le jour paraîtrait libre à tort : date ignorée.
  const date = requested && requested >= start && requested <= end ? requested : null
  const myAvailability = settings.vacationMode ? null : buildMyAvailabilityText(days, now.date, durationMin)

  return (
    <AgendaProvider value={{ today: now.date, from: start, to: end, days, myAvailability }}>
      <AdminCalendar
        bookings={activeStaffId == null ? bookings : bookings.filter((b) => "staffId" in b && b.staffId === activeStaffId)}
        initialDate={date}
        phoneSync={isManager}
        employee={!isManager}
        ownOnly={ownOnly}
        staff={team && isManager ? staffList.map((s) => ({ id: s.id, name: s.displayName })) : undefined}
        activeStaffId={activeStaffId}
      />
    </AgendaProvider>
  )
}
