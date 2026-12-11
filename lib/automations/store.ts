import "server-only"

/**
 * L91 — Accès base des automatisations avancées. Requêtes SQL paramétrées, TOUTES filtrées par
 * `companyId`. Tolérant à l'absence de la migration (`automationSchemaReady`) : rien n'est lu ni
 * écrit tant qu'elle n'est pas appliquée. Logs : identifiants seulement.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { canUseFeature } from "@/lib/licensing/enforce"
import { sendSms } from "@/lib/sms/send"
import { sendEmail } from "@/lib/email/send"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { tenantPublicPathUrl } from "@/lib/tenant-shared"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { normalizeEmailContact, normalizeFrenchMobilePhone } from "@/lib/flow/automation/rules"
import { buildFlowUnsubscribeUrl } from "@/lib/flow/automation/unsubscribe"
import { isPaused } from "@/lib/flow/agent/settings-store"
import {
  debitOneSms,
  flowSchemaReady,
  getFollowupOverrides,
  getOfferedSmsLeft,
  isOptedOut,
  listDoneServices,
  listFormerClients,
  listOptedOut,
  rowsOf,
} from "@/lib/flow/automation/store"
import { isAutomationType, type AutomationType } from "./rules"
import type { AutoCompany, AutomationDeps, NewSend, RuleRow, SendRow } from "./run"

export const AUTOMATIONS_FEATURE = "automations" as const
const TABLES = ["automation_rules", "automation_sends"]

/** Les 2 tables L91 et les tables Flow existent-elles ? Erreur de lecture = non (fail-closed). */
export async function automationSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name IN (${sql.join(TABLES.map((t) => sql`${t}`), sql`, `)})`)
    return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0) === TABLES.length && (await flowSchemaReady())
  } catch {
    return false
  }
}

/* --------------------------------- Réglages -------------------------------- */

export async function getRules(companyId: number): Promise<RuleRow[]> {
  const res = await db.execute(sql`SELECT type, enabled, delay, body FROM automation_rules WHERE "companyId" = ${companyId}`)
  return rowsOf<{ type: string; enabled: boolean; delay: number | null; body: string | null }>(res)
    .filter((r) => isAutomationType(r.type))
    .map((r) => ({ type: r.type as AutomationType, enabled: r.enabled, delay: r.delay == null ? null : Number(r.delay), body: r.body }))
}

/** Une règle est-elle activée ? Absence de ligne ou de table = non (Flow garde alors ses relances). */
export async function isAutomationRuleEnabled(companyId: number, type: AutomationType): Promise<boolean> {
  try {
    const res = await db.execute(sql`SELECT 1 FROM automation_rules WHERE "companyId" = ${companyId} AND type = ${type} AND enabled = true LIMIT 1`)
    return rowsOf(res).length > 0
  } catch {
    return false
  }
}

export async function saveRule(
  companyId: number,
  type: AutomationType,
  value: { enabled: boolean; delay: number | null; body: string | null },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO automation_rules ("companyId", type, enabled, delay, body)
    VALUES (${companyId}, ${type}, ${value.enabled}, ${value.delay}, ${value.body})
    ON CONFLICT ("companyId", type) DO UPDATE SET
      enabled = EXCLUDED.enabled, delay = EXCLUDED.delay, body = EXCLUDED.body, updated_at = now()`)
}

/** L156 — devis et remerciement réglés sur « Me demande ». Table absente : aucun. */
export async function askTypes(companyId: number): Promise<Set<AutomationType>> {
  try {
    const res = await db.execute(sql`SELECT modes->>'quote' AS quote, modes->>'thanks' AS thanks FROM flow_agent_settings WHERE "companyId" = ${companyId}`)
    const r = rowsOf<{ quote: string | null; thanks: string | null }>(res)[0]
    return new Set((["quote", "thanks"] as const).filter((t) => r?.[t] === "ask"))
  } catch (e) {
    const x = e as { code?: string; cause?: { code?: string } } | null
    if ((x?.code ?? x?.cause?.code) === "42P01") return new Set()
    throw e
  }
}

/* ---------------------------------- Journal ---------------------------------- */

type RawSend = {
  id: number
  companyId: number
  event_key: string
  type: string
  status: string
  contact: string | null
  recipient_name: string | null
  recipient_email: string | null
  recipient_phone: string | null
  bookingId: number | null
  serviceId: number | null
  requestId: number | null
  payload: unknown
  created_at: string | Date
}

const COLUMNS = sql.raw(
  `id, "companyId", event_key, type, status, contact, recipient_name, recipient_email, recipient_phone, "bookingId", "serviceId", "requestId", payload, created_at`,
)

function toSend(r: RawSend): SendRow {
  const payload = typeof r.payload === "string" ? (JSON.parse(r.payload) as Record<string, unknown>) : ((r.payload ?? {}) as Record<string, unknown>)
  const num = (v: number | null) => (v == null ? null : Number(v))
  return {
    id: Number(r.id),
    companyId: Number(r.companyId),
    eventKey: r.event_key,
    type: r.type as AutomationType,
    status: r.status,
    contact: r.contact,
    recipientName: r.recipient_name,
    recipientEmail: r.recipient_email,
    recipientPhone: r.recipient_phone,
    bookingId: num(r.bookingId),
    serviceId: num(r.serviceId),
    requestId: num(r.requestId),
    payload,
    createdAt: new Date(r.created_at),
  }
}

export type JournalEntry = { id: number; type: AutomationType; status: string; channel: string | null; reason: string | null; at: Date }

/**
 * Journal d'UN client : lignes de CETTE entreprise rapprochées par e-mail / mobile du client.
 * Jamais de lecture d'une autre entreprise (filtre `companyId` obligatoire).
 */
export async function listClientJournal(companyId: number, email: string | null, phone: string | null, limit = 20): Promise<JournalEntry[]> {
  const e = normalizeEmailContact(email)
  const p = normalizeFrenchMobilePhone(phone)
  if (!e && !p) return []
  const keys = [e, p ? `tel:${p}` : null].filter((k): k is string => !!k)
  try {
    const res = await db.execute(sql`
      SELECT id, type, status, channel, reason, COALESCE(sent_at, created_at) AS at FROM automation_sends
      WHERE "companyId" = ${companyId} AND NOT (status = 'dismissed' AND reason IN ('disabled', 'expired'))
        AND (contact IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)}) ${e ? sql`OR lower(trim(recipient_email)) = ${e}` : sql``})
      ORDER BY COALESCE(sent_at, created_at) DESC, id DESC LIMIT ${Math.min(Math.max(limit, 1), 20)}`)
    return rowsOf<{ id: number; type: string; status: string; channel: string | null; reason: string | null; at: string | Date }>(res)
      .filter((r) => isAutomationType(r.type))
      .map((r) => ({ id: Number(r.id), type: r.type as AutomationType, status: r.status, channel: r.channel, reason: r.reason, at: new Date(r.at) }))
  } catch {
    return []
  }
}

/* ------------------------------ Dépendances réelles ------------------------------ */

function sendOutcome(r: { ok: boolean; id?: string }) {
  return { ok: r.ok, id: r.id }
}

export function realAutomationDeps(): AutomationDeps {
  const rootDomain = () => process.env.NEXT_PUBLIC_ROOT_DOMAIN
  return {
    enabled: () => notificationsRuntimeEnabled(),
    schemaReady: automationSchemaReady,
    async releaseStale() {
      await db.execute(sql`
        UPDATE automation_sends SET status = 'failed', reason = 'interrupted', updated_at = now()
        WHERE status = 'sending' AND updated_at < now() - interval '15 minutes'`)
    },
    async listCompanies(): Promise<AutoCompany[]> {
      // L156 : les entreprises en « Me demande » sont aussi parcourues (propositions, accords en file).
      const agent = await db.execute(sql`SELECT count(*) > 0 AS ok FROM information_schema.tables WHERE table_name = 'flow_agent_settings'`)
      const asking =
        rowsOf<{ ok: boolean }>(agent)[0]?.ok === true
          ? sql`OR EXISTS (SELECT 1 FROM flow_agent_settings a WHERE a."companyId" = c.id AND (a.modes->>'quote' = 'ask' OR a.modes->>'thanks' = 'ask'))`
          : sql``
      const res = await db.execute(sql`
        SELECT c.id, c.name, c.slug, c.timezone FROM companies c
        WHERE c.status IN ('BETA', 'ACTIVE')
          AND (EXISTS (SELECT 1 FROM automation_rules r WHERE r."companyId" = c.id AND r.enabled = true) ${asking})
        ORDER BY c.id`)
      return rowsOf<AutoCompany>(res).map((r) => ({ ...r, id: Number(r.id) }))
    },
    canUse: (companyId) => canUseFeature(companyId, AUTOMATIONS_FEATURE).catch(() => false),
    isPaused: (companyId) => isPaused(companyId),
    getRules,
    askTypes,
    async approve(companyId, id, patch) {
      const res = await db.execute(sql`
        UPDATE automation_sends SET status = 'queued', payload = payload || ${JSON.stringify(patch)}::jsonb, updated_at = now()
        WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING ${COLUMNS}`)
      const r = rowsOf<RawSend>(res)[0]
      return r ? toSend(r) : null
    },
    optedOut: listOptedOut,
    isOptedOut,
    async hasRecentAuto(companyId, contact, now, days, opts) {
      const since = new Date(now.getTime() - days * 86400000).toISOString()
      const mine = await db.execute(sql`
        SELECT 1 FROM automation_sends
        WHERE "companyId" = ${companyId} AND contact = ${contact} AND type <> 'thanks' AND id <> ${opts.exceptId ?? 0}
          AND ((status = 'sent' AND sent_at >= ${since}) OR status = 'sending'
            ${opts.includeQueued ? sql`OR (status IN ('queued', 'proposed') AND created_at >= ${since})` : sql``})
        LIMIT 1`)
      if (rowsOf(mine).length > 0) return true
      const flow = await db.execute(sql`
        SELECT 1 FROM flow_messages
        WHERE "companyId" = ${companyId} AND contact = ${contact} AND kind IN ('followup', 'season')
          AND ((status = 'sent' AND sent_at >= ${since}) OR status = 'sending')
        LIMIT 1`)
      return rowsOf(flow).length > 0
    },
    doneServices: listDoneServices,
    followupOverrides: getFollowupOverrides,
    async openQuotes(companyId) {
      const res = await db.execute(sql`
        SELECT id, token, "customerName" AS name, "customerEmail" AS email, "customerPhone" AS phone, "proposalSentAt" AS sent_at
        FROM custom_requests
        WHERE "companyId" = ${companyId} AND status = 'proposal_sent' AND "proposalSentAt" IS NOT NULL
          AND "proposalSentAt" > now() - interval '60 days'
        ORDER BY id`)
      return rowsOf<{ id: number; token: string; name: string; email: string; phone: string; sent_at: string | Date }>(res).map((r) => ({
        id: Number(r.id),
        token: r.token,
        name: r.name,
        email: r.email,
        phone: r.phone,
        sentAt: new Date(r.sent_at),
      }))
    },
    formerClients: listFormerClients,
    async completedVisits(companyId, sinceYmd) {
      const res = await db.execute(sql`
        SELECT id, date::text AS date, "endTime" AS end_time, "customerName" AS name, "customerEmail" AS email, "customerPhone" AS phone
        FROM bookings
        WHERE "companyId" = ${companyId} AND status = 'completed' AND "isDemoData" = false AND date >= ${sinceYmd}
        ORDER BY date, id`)
      return rowsOf<{ id: number; date: string; end_time: string; name: string; email: string; phone: string }>(res).map((r) => ({
        bookingId: Number(r.id),
        date: r.date,
        endTime: r.end_time,
        name: r.name,
        email: r.email,
        phone: r.phone,
      }))
    },
    async insert(companyId: number, m: NewSend) {
      const res = await db.execute(sql`
        INSERT INTO automation_sends ("companyId", event_key, type, status, contact, recipient_name, recipient_email, recipient_phone,
          "bookingId", "serviceId", "requestId", payload)
        VALUES (${companyId}, ${m.eventKey}, ${m.type}, ${m.status ?? "queued"}, ${m.contact}, ${m.recipientName}, ${m.recipientEmail}, ${m.recipientPhone},
          ${m.bookingId ?? null}, ${m.serviceId ?? null}, ${m.requestId ?? null}, ${JSON.stringify(m.payload)}::jsonb)
        ON CONFLICT ("companyId", event_key) DO NOTHING
        RETURNING id`)
      const r = rowsOf<{ id: number }>(res)[0]
      return r ? Number(r.id) : null
    },
    async listQueued(companyId, limit) {
      const res = await db.execute(sql`
        SELECT ${COLUMNS} FROM automation_sends WHERE "companyId" = ${companyId} AND status = 'queued' ORDER BY id LIMIT ${limit}`)
      return rowsOf<RawSend>(res).map(toSend)
    },
    async claim(companyId, id) {
      const res = await db.execute(sql`
        UPDATE automation_sends SET status = 'sending', updated_at = now()
        WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'queued' RETURNING ${COLUMNS}`)
      const r = rowsOf<RawSend>(res)[0]
      return r ? toSend(r) : null
    },
    async finish(companyId, id, o) {
      await db.execute(sql`
        UPDATE automation_sends SET status = ${o.status}, channel = ${o.channel ?? null}, reason = ${o.reason ?? null},
          provider_message_id = ${o.providerMessageId ?? null},
          sent_at = CASE WHEN ${o.status} = 'sent' THEN now() ELSE sent_at END, updated_at = now()
        WHERE id = ${id} AND "companyId" = ${companyId}`)
    },
    async stillRelevant(row) {
      if (row.type === "quote") {
        if (!row.requestId) return false
        const res = await db.execute(sql`
          SELECT 1 FROM custom_requests WHERE id = ${row.requestId} AND "companyId" = ${row.companyId} AND status = 'proposal_sent' LIMIT 1`)
        return rowsOf(res).length > 0
      }
      if (row.type === "maintenance" || row.type === "inactive") {
        const since = typeof row.payload.since === "string" ? row.payload.since : null
        const email = normalizeEmailContact(row.recipientEmail)
        if (!since || !email) return true
        const res = await db.execute(sql`
          SELECT 1 FROM bookings
          WHERE "companyId" = ${row.companyId} AND status <> 'cancelled' AND lower(trim("customerEmail")) = ${email} AND date > ${since} LIMIT 1`)
        return rowsOf(res).length === 0
      }
      return true
    },
    smsAllowed: (companyId) => canUseFeature(companyId, "sms").catch(() => false),
    smsLeft: getOfferedSmsLeft,
    debitSms: debitOneSms,
    sendSms: async (a) => sendOutcome(await sendSms(a)),
    sendEmail: async (a) => sendOutcome(await sendEmail(a)),
    unsubscribeUrl: (companyId, contact) => buildFlowUnsubscribeUrl(companyId, contact),
    bookingUrl: (c) => humanReservationUrl(c.slug, rootDomain()),
    quoteUrl: (c, token) => tenantPublicPathUrl(`/demande/${token}`, c.slug, rootDomain()),
  }
}
