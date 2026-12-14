import { headers } from "next/headers"
import { getBookingByManageToken, getBookingByReference } from "@/lib/booking/queries"
import { buildClientIcs } from "@/lib/booking/ics"
import { isAgendaRateLimited } from "@/lib/booking/rate-limit"
import { formatDuration } from "@/lib/format"
import { resolveRequestTenant } from "@/lib/tenant"

export const dynamic = "force-dynamic"

const notFound = () => new Response("Introuvable", { status: 404, headers: { "Cache-Control": "no-store" } })

/** Route publique : le tenant vient du serveur, jamais d'un paramètre. 404 générique dans tous les échecs. */
export async function GET(req: Request) {
  const tenant = await resolveRequestTenant()
  if (!tenant) return notFound()
  if (await isAgendaRateLimited(await headers(), tenant.id)) {
    return new Response("Trop de demandes", { status: 429, headers: { "Cache-Control": "no-store" } })
  }
  const url = new URL(req.url)
  const ref = url.searchParams.get("ref")?.trim()
  const token = url.searchParams.get("token")?.trim()
  const data = token
    ? await getBookingByManageToken(token, tenant.id)
    : ref
      ? await getBookingByReference(ref, tenant.id)
      : null
  if (!data || data.booking.status === "cancelled") return notFound()
  const { booking, items } = data
  const ics = buildClientIcs({
    reference: booking.reference,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
    address: booking.address ?? "",
    durationLabel: formatDuration(booking.totalDurationMin),
    serviceNames: items.map((i) => i.serviceName),
    companyName: tenant.name,
    tz: tenant.timezone,
  })
  if (!ics) return notFound()
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="rendez-vous.ics"',
      "Cache-Control": "no-store",
    },
  })
}
