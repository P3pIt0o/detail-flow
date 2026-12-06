import "server-only"

/**
 * L110 — situation réelle de l'entreprise, lue dans SES seules données
 * (`companyId` fourni par le serveur). Ne lève jamais : une lecture en échec
 * = signal absent (on retombe sur la rotation des thèmes).
 *  - impayés : factures émises avec un reste dû (avoirs déduits) ;
 *  - agenda vide : aucune réservation active sur les 7 prochains jours ;
 *  - peu d'avis : moins de 5 avis enregistrés, signal coupé si la source est Google ;
 *  - lieu : réglages existants (je me déplace / j'ai un atelier).
 */
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { getReviewsSourceConfig } from "@/lib/reviews/config"
import { getLocationConfig } from "@/lib/booking/location"
import { addDaysYmd, NO_SIGNALS, type CoachSignals } from "./select"
import { rowsOf } from "./store"

export const FEW_REVIEWS_THRESHOLD = 5
export const EMPTY_AGENDA_DAYS = 7

async function count(query: ReturnType<typeof sql>): Promise<number | null> {
  try {
    return Number(rowsOf<{ n: number }>(await db.execute(query))[0]?.n ?? 0)
  } catch {
    return null
  }
}

export async function loadSignals(companyId: number, today: string): Promise<CoachSignals> {
  if (!Number.isInteger(companyId) || companyId <= 0) return { ...NO_SIGNALS }
  const until = addDaysYmd(today, EMPTY_AGENDA_DAYS - 1)
  const [unpaid, upcoming, reviews, source] = await Promise.all([
    count(sql`
      SELECT count(*)::int AS n FROM invoices i
      WHERE i."companyId" = ${companyId} AND i."documentType" = 'invoice' AND i.status = 'issued' AND i."dueDate" < ${today}::date
        AND i."balanceCents" - coalesce((
          SELECT sum(cn."totalCents") FROM invoices cn
          WHERE cn."companyId" = ${companyId} AND cn."originalInvoiceId" = i.id
            AND cn."documentType" = 'credit_note' AND cn.status IN ('issued', 'paid')
        ), 0) > 0`),
    count(sql`
      SELECT count(*)::int AS n FROM bookings
      WHERE "companyId" = ${companyId} AND date >= ${today}::date AND date <= ${until}::date
        AND status IN ('confirmed', 'pending_deposit')`),
    count(sql`SELECT count(*)::int AS n FROM reviews WHERE "companyId" = ${companyId}`),
    getReviewsSourceConfig(companyId).catch(() => null),
  ])
  return {
    impayes: unpaid !== null && unpaid > 0,
    agenda_vide: upcoming === 0,
    peu_avis: reviews !== null && reviews < FEW_REVIEWS_THRESHOLD && source !== null && source.source !== "google",
  }
}

export async function loadPlace(companyId: number): Promise<{ mobile: boolean; workshop: boolean }> {
  try {
    const c = await getLocationConfig(companyId)
    return { mobile: c.mobileEnabled, workshop: c.workshopEnabled }
  } catch {
    return { mobile: true, workshop: false }
  }
}
