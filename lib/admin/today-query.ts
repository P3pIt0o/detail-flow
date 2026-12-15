import "server-only"
import { sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { invoices } from "@/lib/db/schema"
import { todayInTimezone, TODAY_BOOKINGS_MAX, type MergedClient } from "@/lib/admin/queries"
import { COLLECTED_STATUSES } from "@/lib/admin/financials"
import { RELAUNCH_AFTER_DAYS, samePeriod, TO_FINISH_DAYS, TO_FINISH_SHOWN, type TodayData } from "@/lib/admin/today"
import { buildRebookList, countRebookClients, groupRebookRows, rebookRowsSql, type RebookEntry } from "@/lib/admin/rebook"
import {
  netRevenueSumExpr,
  revenuePeriodDateExpr,
  revenueDocumentFilter,
  excludeCancelledOrDeletedBooking,
} from "@/lib/finance/revenue-sql"
import { addDaysYmd, zonedStartOfDayUtc } from "@/lib/leads/model"
import { isMissingRelationError } from "@/lib/leads/server"
import { flowDataSql } from "@/lib/flow/query"

/**
 * L96 — UNE seule requête pour tout l'écran « Aujourd'hui ».
 *
 * SÉCURITÉ : `companyId` est résolu côté serveur par l'appelant ; CHAQUE
 * sous-requête sur une table tenant filtre par ce `companyId` (booking_items,
 * sans colonne propre, n'est lue qu'à travers une réservation déjà filtrée).
 *
 * Les colonnes ajoutées par des migrations optionnelles sont lues via
 * `to_jsonb(...)->>'colonne'` (NULL si absente, jamais d'erreur).
 */

type Options = {
  timezone: string | null | undefined
  canStats: boolean
  canLeads: boolean
  /** L125 : droit `flow` (bloc Flow de l'accueil). Absent = pas de lecture. */
  canFlow?: boolean
  now?: Date
}

/** Texte de l'erreur et de ses causes (Drizzle encapsule l'erreur PostgreSQL). */
function errorText(err: unknown): string {
  const parts: string[] = []
  let current: unknown = err
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const message = (current as { message?: unknown }).message
    if (typeof message === "string") parts.push(message)
    current = (current as { cause?: unknown }).cause
  }
  return parts.join(" ")
}

function safeTimezone(timezone: string | null | undefined): string {
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: timezone || "Europe/Paris" })
    return timezone || "Europe/Paris"
  } catch {
    return "Europe/Paris"
  }
}

/**
 * Clients à relancer : UNE seule règle pour le compte de l'accueil et la liste `?relance=1`.
 * Une ligne par client (e-mail, sinon téléphone), hors réservations de démonstration.
 */
function lapsedClients(cid: number, today: string): SQL {
  return sql`select * from (
    select
      coalesce(nullif(lower(btrim("customerEmail")), ''), regexp_replace(coalesce("customerPhone", ''), '[^0-9]', '', 'g')) as client_key,
      max(date) filter (where status = 'completed') as last_done,
      bool_or(date >= ${today}::date and status in ('confirmed', 'pending_deposit')) as has_upcoming,
      (array_agg("customerName" order by date desc, id desc))[1] as name,
      max("customerEmail") as email,
      max("customerPhone") as phone,
      count(*)::int as bookings_count,
      coalesce(sum("totalCents") filter (where status <> 'cancelled'), 0)::int as reserved_cents,
      max(id) as anchor_id
    from bookings
    where "companyId" = ${cid} and "isDemoData" = false
    group by 1
  ) c
  where c.client_key <> '' and c.last_done <= ${addDaysYmd(today, -RELAUNCH_AFTER_DAYS)}::date and not c.has_upcoming`
}

/** L185 — acomptes attendus dont la date limite est passée (bornés à l'entreprise). */
export function lateDepositCountSql(companyId: number, today: string): SQL {
  return sql`(
      select count(*)::int from bookings bk
      where bk."companyId" = ${companyId} and bk.status = 'pending_deposit' and bk.date >= ${today}::date
        and coalesce(to_jsonb(bk)->>'depositStatus', '') <> 'received'
        and (to_jsonb(bk)->>'depositDueAt')::timestamp < (now() at time zone 'UTC')
    )`
}

/** Les clients comptés par l'accueil, au format du tableau Clients. `companyId` résolu côté serveur par l'appelant. */
export async function loadLapsedClients(companyId: number, o: Pick<Options, "timezone" | "now">) {
  const today = todayInTimezone(safeTimezone(o.timezone), o.now)
  const result = await db.execute(sql`
    select client_key as key, null::int as "clientId", anchor_id as "anchorBookingId", name,
      nullif(btrim(email), '') as email, nullif(btrim(phone), '') as phone, bookings_count as "bookingsCount",
      reserved_cents as "reservedCents", last_done::text as "lastDate", 'booking' as source
    from (${lapsedClients(companyId, today)}) l
    order by last_done desc, client_key`)
  return (result as unknown as { rows: (Omit<MergedClient, "address" | "notes">)[] }).rows
}

/** L105 : texte → nombre, NULL si la valeur n'est pas un nombre (jamais d'erreur SQL). */
const num = (text: SQL) => sql`(case when ${text} ~ '^-?[0-9]+(\\.[0-9]+)?$' then (${text})::numeric end)`

function buildQuery(cid: number, today: string, tz: string, o: Options, withOptional: boolean, withFlow: boolean): SQL {
  const b = samePeriod(today)
  const since30 = addDaysYmd(today, -29)
  /** Horodatage stocké en UTC → date locale de l'entreprise (AAAA-MM-JJ). */
  const localDate = (timestamp: SQL) => sql`((${timestamp} at time zone 'UTC') at time zone ${tz})::date::text`
  const oldestCreation = localDate(sql`min("createdAt")`)
  const optional = (query: SQL, fallback: SQL) => (withOptional ? query : fallback)
  const zero = sql`0`

  const revenue = (start: string, end: string) => sql`(
    select coalesce(${netRevenueSumExpr}, 0) from ${invoices}
    where ${invoices.companyId} = ${cid}
      and ${revenueDocumentFilter(cid)}
      and ${revenuePeriodDateExpr} >= ${start}::date
      and ${revenuePeriodDateExpr} <= ${end}::date
      and ${excludeCancelledOrDeletedBooking(cid)}
  )`
  const monthBookings = (start: string, end: string) => sql`(
    select count(*)::int from bookings
    where "companyId" = ${cid} and date >= ${start}::date and date <= ${end}::date and status <> 'cancelled'
  )`

  const collected = sql.join(
    COLLECTED_STATUSES.map((s) => sql`${s}`),
    sql`, `,
  )

  const figures = o.canStats
    ? sql`jsonb_build_object(
        'revenueCents', ${revenue(b.monthStart, b.monthEnd)},
        'prevRevenueCents', ${revenue(b.prevStart, b.prevEnd)},
        'bookings', ${monthBookings(b.monthStart, b.monthEnd)},
        'prevBookings', ${monthBookings(b.prevStart, b.prevEnd)},
        'payments', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'status', status, 'grossAmountCents', "grossAmountCents", 'refundedAmountCents', "refundedAmountCents",
            'paidAt', "paidAt", 'refundedAt', "refundedAt")), '[]'::jsonb)
          from payments
          where "companyId" = ${cid} and status in (${collected})
            and (("paidAt"::date >= ${b.prevStart}::date and "paidAt"::date <= ${b.monthEnd}::date)
              or ("refundedAt"::date >= ${b.prevStart}::date and "refundedAt"::date <= ${b.monthEnd}::date))
        ),
        'visits30', ${optional(
          sql`(select coalesce(sum("uniqueVisitors"), 0)::int from tenant_analytics_daily
               where "companyId" = ${cid} and date >= ${since30})`,
          zero,
        )},
        'onlineBookings30', (
          select count(*)::int from bookings bk
          where bk."companyId" = ${cid} and bk."isDemoData" = false and bk.status <> 'cancelled'
            and to_jsonb(bk)->>'manageToken' is not null
            and bk."createdAt" >= ${zonedStartOfDayUtc(since30, tz).toISOString()}::timestamp
        )
      )`
    : sql`null::jsonb`

  const dueBefore = zonedStartOfDayUtc(addDaysYmd(today, 1), tz).toISOString()
  // L105 : visites passées encore « confirmées » des 30 derniers jours, hors démonstration.
  const toFinishWhere = sql`f."companyId" = ${cid} and f.status = 'confirmed' and f."isDemoData" = false
    and f.date < ${today}::date and f.date >= ${addDaysYmd(today, -TO_FINISH_DAYS)}::date`

  return sql`select jsonb_build_object(
    'settings', (
      select jsonb_build_object(
        'businessName', s."businessName", 'businessPhone', s."businessPhone", 'businessAddress', s."businessAddress",
        'billingConfirmed', s."billingProfileConfirmedAt" is not null,
        'vatEnabled', coalesce(to_jsonb(s)->>'vatEnabled', 'false') = 'true',
        'mobileEnabled', coalesce(to_jsonb(s)->>'mobile_service_enabled', 'true') <> 'false',
        'workshopEnabled', coalesce(to_jsonb(s)->>'workshop_enabled', 'false') = 'true',
        'workshopAddress', coalesce(to_jsonb(s)->>'workshop_address', ''),
        'workshopPostalCode', coalesce(to_jsonb(s)->>'workshop_postal_code', ''),
        'workshopCity', coalesce(to_jsonb(s)->>'workshop_city', ''),
        'hasBaseLocation', coalesce(to_jsonb(s)->>'businessLat', '') <> '' and coalesce(to_jsonb(s)->>'businessLng', '') <> '',
        'pricePerKmCents', coalesce(${num(sql`to_jsonb(s)->>'pricePerKmCents'`)}, 0),
        'freeDistanceKm', coalesce(${num(sql`to_jsonb(s)->>'freeDistanceKm'`)}, 0),
        'baseLat', ${num(sql`to_jsonb(s)->>'businessLat'`)},
        'baseLng', ${num(sql`to_jsonb(s)->>'businessLng'`)})
      from settings s where s."companyId" = ${cid} limit 1
    ),
    'serviceCount', (select count(*)::int from services where "companyId" = ${cid} and visible = true),
    'vehicleTypeCount', (select count(*)::int from vehicle_types where "companyId" = ${cid} and active = true),
    'openDayCount', (select count(*)::int from business_hours where "companyId" = ${cid} and "isOpen" = true),
    'publishedPage', ${optional(
      sql`exists (select 1 from public_page_config where "companyId" = ${cid} and "publishedAt" is not null)`,
      sql`false`,
    )},
    'hasBooking', exists (select 1 from bookings where "companyId" = ${cid} and "isDemoData" = false),
    'todayBookings', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t."startTime", t.id), '[]'::jsonb) from (
        select bk.id, bk."customerName", bk."customerPhone", bk.address, bk."startTime", bk.status,
               bk."totalCents", bk."depositCents", bk."isDemoData" as "isDemo",
               to_jsonb(bk)->>'location_type' as "locationType",
               ${num(sql`to_jsonb(bk)->>'addressLat'`)} as lat,
               ${num(sql`to_jsonb(bk)->>'addressLng'`)} as lng,
               (select coalesce(sum(p."grossAmountCents" - coalesce(p."refundedAmountCents", 0)), 0)::int
                from payments p
                where p."companyId" = ${cid} and p."bookingId" = bk.id and p.status in (${collected})) as "paidOnlineCents",
               ${optional(
                 sql`(select coalesce(sum(r."amountCents"), 0)::int from gift_card_redemptions r
                      where r."companyId" = ${cid} and r."bookingId" = bk.id and r.status = 'consumed')`,
                 zero,
               )} as "giftCents",
               (select coalesce(jsonb_agg(jsonb_build_object(
                  'service', i."serviceName", 'brand', i."vehicleBrand", 'model', i."vehicleModel",
                  'type', i."vehicleTypeName") order by i.id), '[]'::jsonb)
                from booking_items i where i."bookingId" = bk.id) as items
        from bookings bk
        where bk."companyId" = ${cid} and bk.date = ${today}::date
          and bk.status in ('confirmed', 'pending_deposit', 'completed')
        order by bk."startTime", bk.id
        limit ${TODAY_BOOKINGS_MAX}
      ) t
    ),
    'nextBooking', (
      select jsonb_build_object(
        'id', nb.id, 'date', nb.date, 'startTime', nb."startTime", 'customerName', nb."customerName",
        'services', (select coalesce(jsonb_agg(i."serviceName" order by i.id) filter (where i."serviceName" is not null), '[]'::jsonb)
                     from booking_items i where i."bookingId" = nb.id))
      from (
        select id, date, "startTime", "customerName" from bookings
      where "companyId" = ${cid} and date > ${today}::date and status in ('confirmed', 'pending_deposit')
        order by date, "startTime", id limit 1
      ) nb
    ),
    'week', (
      select coalesce(jsonb_agg(jsonb_build_object('date', w.date, 'count', w.n) order by w.date), '[]'::jsonb) from (
        select date, count(*)::int as n from bookings
        where "companyId" = ${cid} and date >= ${today}::date and date <= ${addDaysYmd(today, 6)}::date
          and status in ('confirmed', 'pending_deposit', 'completed')
        group by date
      ) w
    ),
    'toFinish', (
      select jsonb_build_object(
        'total', (select count(*)::int from bookings f where ${toFinishWhere}),
        'items', (
          select coalesce(jsonb_agg(to_jsonb(t) order by t.date desc, t."startTime" desc, t.id desc), '[]'::jsonb) from (
            select f.id, f.date::text as date, f."startTime", f."customerName",
              (select coalesce(nullif(btrim(concat_ws(' ', i."vehicleBrand", i."vehicleModel")), ''), i."vehicleTypeName")
               from booking_items i where i."bookingId" = f.id order by i.id limit 1) as vehicle
            from bookings f where ${toFinishWhere}
            order by f.date desc, f."startTime" desc, f.id desc
            limit ${TO_FINISH_SHOWN}
          ) t
        )
      )
    ),
    'lapsed', (
      select case when count(*) > 0 then jsonb_build_object('count', count(*)) end from (${lapsedClients(cid, today)}) l
    ),
    'rebook', ${rebookRowsSql(cid)},
    'pendingDeposit', (
      select count(*)::int from bookings
      where "companyId" = ${cid} and status = 'pending_deposit' and date >= ${today}::date
    ),
    'pendingDepositId', (
      select min(id) from bookings
      where "companyId" = ${cid} and status = 'pending_deposit' and date >= ${today}::date
    ),
    'pendingDepositSince', (
      select ${oldestCreation} from bookings
      where "companyId" = ${cid} and status = 'pending_deposit' and date >= ${today}::date
    ),
    'lateDepositCount', ${lateDepositCountSql(cid, today)},
    'requests', (
      select jsonb_build_object(
        'newCount', count(*) filter (where status = 'new'),
        'acceptedCount', count(*) filter (where status = 'accepted'),
        'quoteSentCount', count(*) filter (where status = 'proposal_sent'),
        'firstActionId', max(id) filter (where status in ('new', 'accepted')),
        'since', ${localDate(sql`min("createdAt") filter (where status in ('new', 'accepted'))`)})
      from custom_requests where "companyId" = ${cid}
    ),
    'unpaid', (
      select jsonb_build_object(
        'count', count(*), 'cents', coalesce(sum(u.remaining), 0),
        'currencies', coalesce(jsonb_agg(distinct u.currency), '[]'::jsonb), 'firstId', max(u.id),
        'since', min(u."issueDate")::text)
      from (
        select i.id, i."issueDate", coalesce(nullif(upper(btrim(i."currencyCode")), ''), 'EUR') as currency,
          i."balanceCents" - coalesce((
            select sum(cn."totalCents") from invoices cn
            where cn."companyId" = ${cid} and cn."originalInvoiceId" = i.id
              and cn."documentType" = 'credit_note' and cn.status in ('issued', 'paid')
          ), 0) as remaining
        from invoices i
        where i."companyId" = ${cid} and i."documentType" = 'invoice' and i.status = 'issued'
      ) u
      where u.remaining > 0
    ),
    'subscriptionRequests', ${optional(
      sql`(select count(*)::int from maintenance_subscription_requests
           where "companyId" = ${cid} and status = 'pending' and ("expiresAt" is null or "expiresAt" > now()))`,
      zero,
    )},
    'subscriptionSince', ${optional(
      sql`(select ${oldestCreation} from maintenance_subscription_requests
           where "companyId" = ${cid} and status = 'pending' and ("expiresAt" is null or "expiresAt" > now()))`,
      sql`null::text`,
    )},
    'cancellationRequests', ${optional(
      sql`(select count(*)::int from maintenance_cancellation_requests where "companyId" = ${cid} and status = 'pending')`,
      zero,
    )},
    'cancellationSince', ${optional(
      sql`(select ${oldestCreation} from maintenance_cancellation_requests where "companyId" = ${cid} and status = 'pending')`,
      sql`null::text`,
    )},
    'leadsDue', ${
      o.canLeads
        ? optional(
            sql`(select count(*)::int from leads
                 where "companyId" = ${cid} and "nextFollowUpAt" <= ${dueBefore}::timestamp
                   and status in ('NEW', 'CONTACTED', 'APPOINTMENT_BOOKED'))`,
            zero,
          )
        : zero
    },
    'figures', ${figures},
    'flow', ${o.canFlow && withFlow ? flowDataSql(cid, today) : sql`null::jsonb`}
  ) as data`
}

export async function loadTodayData(companyId: number, o: Options): Promise<TodayData> {
  const tz = safeTimezone(o.timezone)
  const today = todayInTimezone(tz, o.now)

  const run = async (withOptional: boolean, withFlow: boolean) => {
    const result = await db.execute(buildQuery(companyId, today, tz, o, withOptional, withFlow))
    return (result as unknown as { rows: { data: Omit<TodayData, "today"> }[] }).rows[0].data
  }

  let data: Omit<TodayData, "today"> & { rebook?: RebookEntry[] | null }
  try {
    data = await run(true, true)
  } catch (err) {
    // Table optionnelle absente (migration non appliquée) : l'accueil reste utilisable.
    if (!isMissingRelationError(err)) throw err
    if (o.canFlow && errorText(err).includes("flow_profiles")) {
      // L125 : seule la table de Flow manque → les autres blocs restent justes.
      try {
        data = await run(true, false)
      } catch (again) {
        if (!isMissingRelationError(again)) throw again
        data = await run(false, false)
      }
    } else {
      data = await run(false, false)
    }
  }

  // L106 : seul le nombre de clients à relancer sort d'ici (la liste a sa page).
  const { rebook, ...rest } = data
  return {
    ...rest,
    rebookCount: countRebookClients(buildRebookList(groupRebookRows(rebook ?? [], today), today)),
    today,
    settings: data.settings ?? {
      businessName: null,
      businessPhone: null,
      businessAddress: null,
      billingConfirmed: false,
      mobileEnabled: true,
      workshopEnabled: false,
      workshopAddress: "",
      workshopPostalCode: "",
      workshopCity: "",
      hasBaseLocation: false,
      vatEnabled: false,
      pricePerKmCents: 0,
      freeDistanceKm: 0,
      baseLat: null,
      baseLng: null,
    },
    figures: data.figures ? { ...data.figures, ...samePeriod(today) } : null,
  }
}
