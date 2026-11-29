import { getBookingsBetween } from "@/lib/admin/queries"
import { AdminCalendar } from "@/components/admin/admin-calendar"
import { parseCalendarDate } from "@/lib/admin/today"

export const metadata = { title: "Calendrier" }
export const dynamic = "force-dynamic"

export default async function CalendrierPage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  const requested = parseCalendarDate((await searchParams).date)
  // On charge une large fenêtre (±3 mois) pour naviguer sans recharger.
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth() - 3, 1).toISOString().slice(0, 10)
  const end = new Date(now.getFullYear(), now.getMonth() + 4, 0).toISOString().slice(0, 10)
  const bookings = await getBookingsBetween(start, end)
  // Hors de la fenêtre chargée, le jour paraîtrait libre à tort : date ignorée.
  const date = requested && requested >= start && requested <= end ? requested : null

  return <AdminCalendar bookings={bookings} initialDate={date} phoneSync />
}
