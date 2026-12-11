import "server-only"

/**
 * L90 — Accès base des campagnes. RÈGLE : chaque requête sur une table tenant
 * filtre par "companyId" ; le companyId vient de requireCompanyMember() (admin),
 * de la ligne en base (passe cron) ou de la ligne du destinataire retrouvée par
 * sa référence puis vérifiée par jeton HMAC (liens publics).
 *
 * Logs : uniquement ids et codes, jamais d'e-mail, de téléphone ni de jeton.
 */

import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { clientCampaignRecipients, clientCampaigns } from "@/lib/db/schema"
import { loadLicenseContext } from "@/lib/licensing/server"
import { campaignFeatureAllowed } from "./access"
import { sendEmail } from "@/lib/email/send"
import { allocateDeltaToTenant, sendSms, tenantHasSmsSubAccount } from "@/lib/sms/send"
import { ensureMonthlySmsGrant } from "@/lib/sms/credits"
import { grantMonthlyAndAllocate } from "@/lib/sms/allocation-core"
import { resolvePublicBaseUrl } from "@/lib/notifications/runtime"
import { humanReservationUrl } from "@/lib/admin/public-link"
import {
  CAMPAIGNS_REQUIRED_COLUMNS,
  CAMPAIGNS_REQUIRED_UNIQUE_INDEXES,
  CAMPAIGN_HOURLY_WINDOW_MS,
  CLICK_ATTRIBUTION_DAYS,
  STALE_SENDING_MINUTES,
  campaignGlobalEmailLimit,
  campaignPassDeadline,
  campaignsEnabled,
  evaluateCampaignsSchema,
  type CampaignChannel,
  type CampaignSegment,
  type HistoryRow,
  type UnsubscribedSets,
} from "./core"
import { isValidRef, newRecipientRef, verifyCampaignToken } from "./tokens"
import {
  runCampaignPass,
  type CampaignPassResult,
  type ClaimedRecipient,
  type CompanyInfo,
  type CreatePorts,
  type CampaignFeature,
  type DueCampaign,
  type FinishOutcome,
  type LinkContext,
  type PassPorts,
  type PersistArgs,
  type PersistResult,
} from "./engine"

/** Classe de verrou advisory « campagnes » (distincte de SMS_ALLOCATION_LOCK_CLASS). */
export const CAMPAIGN_LOCK_CLASS = 0x4c3930 // "L90"

function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

function iso(d: Date): string {
  return d.toISOString()
}

/* --------------------------------- Schéma --------------------------------- */

export async function campaignsSchemaReady(): Promise<boolean> {
  try {
    const tables = Object.keys(CAMPAIGNS_REQUIRED_COLUMNS)
    const [colsRes, idxRes] = await Promise.all([
      db.execute(
        sql`SELECT table_name, column_name FROM information_schema.columns
            WHERE table_schema = ANY(current_schemas(false))
            AND table_name IN (${sql.join(tables.map((t) => sql`${t}`), sql`, `)})`,
      ),
      db.execute(
        sql`SELECT indexname, indexdef FROM pg_indexes
            WHERE schemaname = ANY(current_schemas(false))
            AND indexname IN (${sql.join(CAMPAIGNS_REQUIRED_UNIQUE_INDEXES.map((n) => sql`${n}`), sql`, `)})`,
      ),
    ])
    return evaluateCampaignsSchema(rowsOf(colsRes), rowsOf(idxRes))
  } catch {
    return false
  }
}

/* -------------------------------- Lectures -------------------------------- */

export async function getCompanyInfo(companyId: number): Promise<CompanyInfo | null> {
  const row = rowsOf<{ name: string; timezone: string | null; slug: string; email: string | null; status: string | null }>(
    await db.execute(sql`SELECT name, timezone, slug, email, status FROM companies WHERE id = ${companyId} LIMIT 1`),
  )[0]
  return row
    ? { name: row.name, timezone: row.timezone || "Europe/Paris", slug: row.slug, email: row.email, status: row.status }
    : null
}

export async function listCompanyServices(companyId: number): Promise<{ id: number; name: string }[]> {
  return rowsOf<{ id: number; name: string }>(
    await db.execute(sql`SELECT id, name FROM services WHERE "companyId" = ${companyId} ORDER BY "sortOrder", name`),
  ).map((r) => ({ id: Number(r.id), name: r.name }))
}

async function serviceNameFor(companyId: number, serviceId: number): Promise<string | null> {
  const row = rowsOf<{ name: string }>(
    await db.execute(sql`SELECT name FROM services WHERE id = ${serviceId} AND "companyId" = ${companyId} LIMIT 1`),
  )[0]
  return row?.name ?? null
}

/** Historique des réservations réelles (hors démo) du tenant ; l'acompte en attente sert à repérer les RDV à venir. */
async function historyFor(companyId: number): Promise<HistoryRow[]> {
  const rows = rowsOf<{
    email: string | null
    phone: string | null
    name: string | null
    date: string
    status: string
    service_ids: number[] | null
  }>(
    await db.execute(sql`
      SELECT b."customerEmail" AS email, b."customerPhone" AS phone, b."customerName" AS name,
             b.date::text AS date, b.status,
             COALESCE(array_agg(DISTINCT bi."serviceId") FILTER (WHERE bi."serviceId" IS NOT NULL), '{}') AS service_ids
      FROM bookings b
      LEFT JOIN booking_items bi ON bi."bookingId" = b.id
      WHERE b."companyId" = ${companyId} AND b."isDemoData" = false AND b.status IN ('confirmed', 'completed', 'pending_deposit')
      GROUP BY b.id`),
  )
  return rows.map((r) => ({
    email: r.email,
    phone: r.phone,
    name: r.name ?? "",
    date: r.date,
    status: r.status,
    isDemo: false,
    serviceIds: (r.service_ids ?? []).map(Number),
  }))
}

async function unsubscribedFor(companyId: number): Promise<UnsubscribedSets> {
  const rows = rowsOf<{ channel: string; contact: string }>(
    await db.execute(sql`SELECT channel, contact FROM client_campaign_unsubscribes WHERE "companyId" = ${companyId}`),
  )
  const out: UnsubscribedSets = { emails: new Set(), phones: new Set() }
  for (const r of rows) (r.channel === "sms" ? out.phones : out.emails).add(r.contact)
  // Un désinscrit des relances Flow ne reçoit pas non plus les campagnes (lecture seule).
  // Clé Flow : e-mail normalisé, sinon « tel:33… ».
  if (await flowOptOutsReady()) {
    const flow = rowsOf<{ contact: string }>(
      await db.execute(sql`SELECT contact FROM flow_opt_outs WHERE "companyId" = ${companyId}`),
    )
    for (const { contact } of flow) {
      if (contact.startsWith("tel:")) out.phones.add(contact.slice(4))
      else out.emails.add(contact)
    }
  }
  return out
}

/** Table absente (migration Flow non appliquée) = aucun désinscrit Flow ; toute autre erreur remonte. */
async function flowOptOutsReady(): Promise<boolean> {
  const row = rowsOf<{ ok: boolean }>(await db.execute(sql`SELECT to_regclass('flow_opt_outs') IS NOT NULL AS ok`))[0]
  return row?.ok === true
}

/**
 * SMS offerts du mois : attribution idempotente puis allocation au sous-compte, comme
 * le cron des rappels. Un échec n'empêche pas de lire le solde existant.
 */
async function refreshMonthlySms(companyId: number): Promise<void> {
  try {
    await grantMonthlyAndAllocate(companyId, {
      grant: ensureMonthlySmsGrant,
      hasSubAccount: tenantHasSmsSubAccount,
      allocate: allocateDeltaToTenant,
    })
  } catch (e) {
    console.error("[campaigns] sms_grant_error", { companyId, error: e instanceof Error ? e.name : "unknown" })
  }
}

async function smsBalance(companyId: number): Promise<number> {
  await refreshMonthlySms(companyId)
  const row = rowsOf<{ balance: number }>(
    await db.execute(sql`SELECT balance FROM sms_credits WHERE "companyId" = ${companyId} LIMIT 1`),
  )[0]
  return row ? Number(row.balance) : 0
}

function linkContext(): LinkContext | null {
  const secret = process.env.BETTER_AUTH_SECRET
  const base = resolvePublicBaseUrl()
  if (!secret || !secret.trim() || !base) return null
  return { base, secret }
}

/* ------------------------------ Création ------------------------------ */

const RECIPIENT_CHUNK = 500
const DUPLICATE_WINDOW_MINUTES = 10
/** Entre deux e-mails : reste sous la limite de 2 requêtes par seconde de Resend. */
const EMAIL_PAUSE_MS = 600

/**
 * UNE transaction : réservation des crédits (UPDATE conditionnel « balance ≥
 * besoin », sous verrou de ligne : deux validations simultanées ne peuvent pas
 * toutes deux passer), puis campagne et destinataires. Solde insuffisant : rien
 * n'est écrit.
 */
async function persistCampaign(args: PersistArgs): Promise<PersistResult> {
  // Avant la transaction : l'attribution et l'allocation ont leurs propres verrous.
  if (args.creditsNeeded > 0) await refreshMonthlySms(args.companyId)
  return db.transaction(async (tx) => {
    // Double validation (deux onglets, réponse perdue puis nouveau clic) : sous le verrou
    // de l'entreprise, une campagne identique et récente n'est ni recréée ni redébitée.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${CAMPAIGN_LOCK_CLASS}::int, ${args.companyId}::int)`)
    const { draft } = args
    const when = draft.scheduledAt.getTime() <= Date.now() ? sql`"scheduledAt" <= ${iso(new Date())}` : sql`"scheduledAt" = ${iso(draft.scheduledAt)}`
    const twin = rowsOf(
      await tx.execute(sql`
        SELECT 1 FROM client_campaigns
        WHERE "companyId" = ${args.companyId} AND status <> 'cancelled'
          AND segment = ${draft.segment} AND channel = ${draft.channel} AND body = ${draft.body}
          AND "serviceId" IS NOT DISTINCT FROM ${draft.serviceId}::int
          AND subject IS NOT DISTINCT FROM ${draft.subject}::text
          AND ${when}
          AND "createdAt" > NOW() - make_interval(mins => ${DUPLICATE_WINDOW_MINUTES}::int)
        LIMIT 1`),
    )
    if (twin.length > 0) return { ok: false as const, reason: "duplicate" as const }
    if (args.creditsNeeded > 0) {
      const debited = rowsOf(
        await tx.execute(sql`
          UPDATE sms_credits SET balance = balance - ${args.creditsNeeded}, "updatedAt" = NOW()
          WHERE "companyId" = ${args.companyId} AND balance >= ${args.creditsNeeded}
          RETURNING balance`),
      )
      if (debited.length === 0) {
        const bal = rowsOf<{ balance: number }>(
          await tx.execute(sql`SELECT balance FROM sms_credits WHERE "companyId" = ${args.companyId} LIMIT 1`),
        )[0]
        return { ok: false as const, reason: "insufficient_credits" as const, balance: bal ? Number(bal.balance) : 0 }
      }
    }
    const now = new Date()
    const [campaign] = await tx
      .insert(clientCampaigns)
      .values({
        companyId: args.companyId,
        segment: args.draft.segment,
        serviceId: args.draft.serviceId,
        serviceName: args.serviceName,
        channel: args.draft.channel,
        subject: args.draft.subject,
        body: args.draft.body,
        status: args.draft.scheduledAt.getTime() <= now.getTime() ? "sending" : "scheduled",
        scheduledAt: args.draft.scheduledAt,
        recipientsCount: args.recipients.length,
        creditsReserved: args.creditsNeeded,
        createdByUserId: args.createdByUserId,
      })
      .returning({ id: clientCampaigns.id })
    for (let i = 0; i < args.recipients.length; i += RECIPIENT_CHUNK) {
      await tx.insert(clientCampaignRecipients).values(
        args.recipients.slice(i, i + RECIPIENT_CHUNK).map((r) => ({
          companyId: args.companyId,
          campaignId: campaign.id,
          ref: r.ref,
          contactKey: r.contactKey,
          email: r.email,
          phone: r.phone,
          name: r.name,
          smsText: r.smsText,
          creditsHeld: r.creditsHeld,
        })),
      )
    }
    return { ok: true as const, campaignId: campaign.id }
  })
}

/**
 * Droit campagnes (création, passe, écrans) : comme `canUseFeature`, mais un compte
 * LEGACY (sans offre) est refusé. Voir `./access`.
 */
export async function canUseCampaignFeature(companyId: number, key: CampaignFeature): Promise<boolean> {
  return campaignFeatureAllowed(await loadLicenseContext(companyId), key, new Date())
}

export function createPorts(): CreatePorts {
  return {
    enabled: () => campaignsEnabled(),
    canUse: canUseCampaignFeature,
    schemaReady: campaignsSchemaReady,
    company: getCompanyInfo,
    serviceName: serviceNameFor,
    history: historyFor,
    unsubscribed: unsubscribedFor,
    balance: smsBalance,
    linkContext,
    newRef: newRecipientRef,
    persist: persistCampaign,
  }
}

/* ------------------------------ Annulation ------------------------------ */

/**
 * Annule une campagne du tenant (statuts autorisés `from`) et rend, en une seule
 * instruction, les crédits des destinataires encore « en attente ». Un
 * destinataire déjà réclamé par une passe n'est pas touché (FOR UPDATE + statut).
 */
async function cancelCampaignRow(companyId: number, campaignId: number, from: string[], now: Date): Promise<boolean> {
  const res = rowsOf<{ cancelled: number }>(
    await db.execute(sql`
      WITH c AS (
        UPDATE client_campaigns SET status = 'cancelled', "finishedAt" = ${iso(now)}, "updatedAt" = ${iso(now)}
        WHERE id = ${campaignId} AND "companyId" = ${companyId}
          AND status IN (${sql.join(from.map((s) => sql`${s}`), sql`, `)})
        RETURNING id
      ),
      old AS (
        SELECT r.id, r."creditsHeld" AS held FROM client_campaign_recipients r
        WHERE r."campaignId" IN (SELECT id FROM c) AND r."companyId" = ${companyId} AND r.status = 'pending'
        FOR UPDATE
      ),
      upd AS (
        UPDATE client_campaign_recipients r SET status = 'cancelled'
        FROM old WHERE r.id = old.id AND r.status = 'pending'
        RETURNING old.held AS held
      ),
      refund AS (
        UPDATE sms_credits SET balance = balance + (SELECT COALESCE(SUM(held), 0) FROM upd), "updatedAt" = ${iso(now)}
        WHERE "companyId" = ${companyId} AND (SELECT COALESCE(SUM(held), 0) FROM upd) > 0
        RETURNING 1
      )
      SELECT (SELECT COUNT(*) FROM c)::int AS cancelled, (SELECT COUNT(*) FROM refund)::int AS refunded`),
  )[0]
  return Number(res?.cancelled ?? 0) > 0
}

/** Action admin : annule une campagne programmée, ou arrête ce qui n'est pas encore parti. */
export async function cancelScheduledCampaign(companyId: number, campaignId: number): Promise<boolean> {
  return cancelCampaignRow(companyId, campaignId, ["scheduled", "sending"], new Date())
}

/* --------------------------------- Passe --------------------------------- */

async function claimBatch(
  companyId: number,
  campaignId: number,
  now: Date,
  allowance: (sentLastHour: number) => number,
): Promise<ClaimedRecipient[]> {
  return db.transaction(async (tx) => {
    // Verrou par entreprise : comptage + réclamation sérialisés (limite horaire stricte).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${CAMPAIGN_LOCK_CLASS}::int, ${companyId}::int)`)
    const since = new Date(now.getTime() - CAMPAIGN_HOURLY_WINDOW_MS)
    const count = rowsOf<{ n: number }>(
      await tx.execute(sql`
        SELECT COUNT(*)::int AS n FROM client_campaign_recipients
        WHERE "companyId" = ${companyId} AND "attemptAt" > ${iso(since)}`),
    )[0]
    let allow = allowance(Number(count?.n ?? 0))
    if (allow <= 0) return []
    const campaign = rowsOf<{ channel: string }>(
      await tx.execute(sql`SELECT channel FROM client_campaigns WHERE id = ${campaignId} AND "companyId" = ${companyId} LIMIT 1`),
    )[0]
    if (campaign?.channel === "email") {
      // Plafond partagé : verrou commun (clé 0, aucun tenant) puis SIMPLE COMPTAGE tous
      // tenants confondus ; aucune donnée d'un autre tenant n'est lue ni modifiée.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${CAMPAIGN_LOCK_CLASS}::int, 0)`)
      const all = rowsOf<{ n: number }>(
        await tx.execute(sql`
          SELECT COUNT(*)::int AS n FROM client_campaign_recipients r
          JOIN client_campaigns c ON c.id = r."campaignId"
          WHERE c.channel = 'email' AND r."attemptAt" > ${iso(since)}`),
      )[0]
      allow = Math.min(allow, campaignGlobalEmailLimit() - Number(all?.n ?? 0))
    }
    if (allow <= 0) return []
    const rows = rowsOf<{
      id: number
      ref: string
      email: string | null
      phone: string | null
      name: string
      smsText: string | null
      creditsHeld: number
    }>(
      await tx.execute(sql`
        WITH picked AS MATERIALIZED (
          -- Matérialisée : en « id IN (… LIMIT) », PostgreSQL peut réévaluer la sous-requête et dépasser la limite.
          SELECT id FROM client_campaign_recipients
          WHERE "campaignId" = ${campaignId} AND "companyId" = ${companyId} AND status = 'pending'
          ORDER BY id LIMIT ${allow}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE client_campaign_recipients r SET status = 'sending', "attemptAt" = ${iso(now)}
        FROM picked
        WHERE r.id = picked.id AND r.status = 'pending' AND r."companyId" = ${companyId}
        RETURNING r.id, r.ref, r.email, r.phone, r.name, r."smsText" AS "smsText", r."creditsHeld" AS "creditsHeld"`),
    )
    return rows.map((r) => ({ ...r, id: Number(r.id), creditsHeld: Number(r.creditsHeld) }))
  })
}

async function finishRecipient(
  companyId: number,
  recipientId: number,
  outcome: FinishOutcome,
  now: Date,
  errorCode: string | null = null,
): Promise<void> {
  if (outcome === "sent") {
    await db.execute(sql`
      UPDATE client_campaign_recipients SET status = 'sent', "sentAt" = ${iso(now)}, "errorCode" = NULL
      WHERE id = ${recipientId} AND "companyId" = ${companyId} AND status = 'sending'`)
    return
  }
  if (outcome === "uncertain") {
    await db.execute(sql`
      UPDATE client_campaign_recipients SET status = 'uncertain', "errorCode" = ${errorCode}
      WHERE id = ${recipientId} AND "companyId" = ${companyId} AND status = 'sending'`)
    return
  }
  if (outcome === "retry") {
    // Rien n'est parti : ne compte pas dans la limite horaire. Si la campagne a été
    // arrêtée entre-temps, la ligne est annulée et son crédit rendu (une fois).
    await db.execute(sql`
      WITH upd AS (
        UPDATE client_campaign_recipients r
        SET status = CASE WHEN c.status = 'cancelled' THEN 'cancelled' ELSE 'pending' END, "attemptAt" = NULL
        FROM client_campaigns c
        WHERE c.id = r."campaignId" AND c."companyId" = ${companyId}
          AND r.id = ${recipientId} AND r."companyId" = ${companyId} AND r.status = 'sending'
        RETURNING CASE WHEN c.status = 'cancelled' THEN r."creditsHeld" ELSE 0 END AS held
      )
      UPDATE sms_credits SET balance = balance + (SELECT COALESCE(SUM(held), 0) FROM upd), "updatedAt" = ${iso(now)}
      WHERE "companyId" = ${companyId} AND (SELECT COALESCE(SUM(held), 0) FROM upd) > 0`)
    return
  }
  // Échec net ou désinscription : crédit rendu UNE fois (transition gardée « sending »).
  // Désinscrit ou non relancé : aucun appel fournisseur, la ligne sort du quota horaire.
  const notAttempted = outcome === "unsubscribed" || outcome === "cancelled"
  await db.execute(sql`
    WITH upd AS (
      UPDATE client_campaign_recipients SET status = ${outcome}, "errorCode" = ${errorCode},
        "attemptAt" = CASE WHEN ${notAttempted}::boolean THEN NULL ELSE "attemptAt" END
      WHERE id = ${recipientId} AND "companyId" = ${companyId} AND status = 'sending'
      RETURNING "creditsHeld" AS held
    )
    UPDATE sms_credits SET balance = balance + (SELECT COALESCE(SUM(held), 0) FROM upd), "updatedAt" = ${iso(now)}
    WHERE "companyId" = ${companyId} AND (SELECT COALESCE(SUM(held), 0) FROM upd) > 0`)
}

export function passPorts(): PassPorts {
  return {
    enabled: () => campaignsEnabled(),
    schemaReady: campaignsSchemaReady,
    async markStale(now) {
      const cutoff = new Date(now.getTime() - STALE_SENDING_MINUTES * 60_000)
      return rowsOf(
        await db.execute(sql`
          UPDATE client_campaign_recipients SET status = 'uncertain', "errorCode" = 'stale'
          WHERE status = 'sending' AND "attemptAt" < ${iso(cutoff)}
          RETURNING id`),
      ).length
    },
    async activateDue(now) {
      return rowsOf(
        await db.execute(sql`
          UPDATE client_campaigns SET status = 'sending', "updatedAt" = ${iso(now)}
          WHERE status = 'scheduled' AND "scheduledAt" <= ${iso(now)}
          RETURNING id`),
      ).length
    },
    async sendingCampaigns() {
      // Toutes les campagnes en cours (le budget de temps borne la passe), les entreprises
      // les moins récemment servies d'abord : aucune n'en affame une autre.
      return rowsOf<DueCampaign>(
        await db.execute(sql`
          SELECT c.id, c."companyId" AS "companyId", c.channel, c.subject, c.body, c.segment FROM client_campaigns c
          WHERE c.status = 'sending'
          ORDER BY (
            SELECT MAX(r."attemptAt") FROM client_campaign_recipients r
            WHERE r."companyId" = c."companyId"
          ) ASC NULLS FIRST, (
            SELECT MAX(r."attemptAt") FROM client_campaign_recipients r
            WHERE r."campaignId" = c.id AND r."companyId" = c."companyId"
          ) ASC NULLS FIRST, c.id`),
      ).map((c): DueCampaign => ({ ...c, id: Number(c.id), companyId: Number(c.companyId) }))
    },
    canUse: canUseCampaignFeature,
    company: getCompanyInfo,
    history: historyFor,
    async cancelCampaign(companyId, campaignId, now) {
      await cancelCampaignRow(companyId, campaignId, ["scheduled", "sending"], now)
    },
    claim: claimBatch,
    async isUnsubscribed(companyId, email, phone) {
      const rows = rowsOf(
        await db.execute(sql`
          SELECT 1 FROM client_campaign_unsubscribes
          WHERE "companyId" = ${companyId}
            AND ((channel = 'email' AND contact = ${email ?? ""}) OR (channel = 'sms' AND contact = ${phone ?? ""}))
          LIMIT 1`),
      )
      if (rows.length > 0) return true
      if (!(await flowOptOutsReady())) return false
      const flow = rowsOf(
        await db.execute(sql`
          SELECT 1 FROM flow_opt_outs
          WHERE "companyId" = ${companyId} AND contact IN (${email ?? ""}, ${phone ? `tel:${phone}` : ""})
          LIMIT 1`),
      )
      return flow.length > 0
    },
    linkContext,
    sendEmail: (args) => sendEmail(args),
    sendSms: (args) => sendSms(args),
    finish: finishRecipient,
    async completeIfDrained(companyId, campaignId, now) {
      await db.execute(sql`
        UPDATE client_campaigns SET status = 'done', "finishedAt" = ${iso(now)}, "updatedAt" = ${iso(now)}
        WHERE id = ${campaignId} AND "companyId" = ${companyId} AND status = 'sending'
          AND NOT EXISTS (
            SELECT 1 FROM client_campaign_recipients
            WHERE "campaignId" = ${campaignId} AND "companyId" = ${companyId} AND status IN ('pending', 'sending')
          )`)
    },
  }
}

/**
 * Point d'entrée cron (ajouté à /api/cron/notifications). Échéance : voir
 * `campaignPassDeadline` ; au-delà, plus rien n'est réclamé et les destinataires
 * réclamés non traités repassent « en attente » pour la passe suivante.
 * `routeStartMs` = début de la route cron (avant les notifications).
 */
export function processDueCampaigns(now: Date = new Date(), routeStartMs: number = Date.now()): Promise<CampaignPassResult> {
  const deadline = campaignPassDeadline(routeStartMs, Date.now())
  return runCampaignPass(now, passPorts(), {
    timeLeftMs: () => deadline - Date.now(),
    pause: () => new Promise((resolve) => setTimeout(resolve, EMAIL_PAUSE_MS)),
  })
}

/* ------------------------------- Historique ------------------------------- */

export type CampaignHistoryRow = {
  id: number
  segment: CampaignSegment
  serviceName: string | null
  channel: CampaignChannel
  status: string
  scheduledAt: Date
  recipientsCount: number
  sent: number
  failed: number
  uncertain: number
  unsubscribed: number
  pending: number
  notRelaunched: number
  clicks: number
  bookingsFromLink: number
}

export async function listCampaigns(companyId: number): Promise<CampaignHistoryRow[]> {
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      SELECT c.id, c.segment, c."serviceName" AS service_name, c.channel, c.status, c."scheduledAt" AS scheduled_at,
             c."recipientsCount" AS recipients_count,
             COUNT(r.id) FILTER (WHERE r.status = 'sent')::int AS sent,
             COUNT(r.id) FILTER (WHERE r.status = 'failed')::int AS failed,
             COUNT(r.id) FILTER (WHERE r.status = 'uncertain')::int AS uncertain,
             COUNT(r.id) FILTER (WHERE r.status = 'unsubscribed')::int AS unsubscribed,
             COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'sending'))::int AS pending,
             COUNT(r.id) FILTER (WHERE r.status = 'cancelled' AND r."errorCode" = 'no_longer_inactive')::int AS not_relaunched,
             COUNT(r.id) FILTER (WHERE r."clickedAt" IS NOT NULL)::int AS clicks,
             COUNT(r.id) FILTER (WHERE r."clickedAt" IS NOT NULL AND EXISTS (
               SELECT 1 FROM bookings b
               WHERE b."companyId" = c."companyId" AND b."isDemoData" = false AND b.status <> 'cancelled'
                 -- Même contact : e-mail, ou 9 derniers chiffres du téléphone (06… et 336…).
                 AND (lower(trim(b."customerEmail")) = r.email
                   OR right(regexp_replace(b."customerPhone", '[^0-9]', '', 'g'), 9) = right(r.phone, 9))
                 AND b."createdAt" >= r."clickedAt"
                 AND b."createdAt" <= r."clickedAt" + make_interval(days => ${CLICK_ATTRIBUTION_DAYS})
             ))::int AS bookings_from_link
      FROM client_campaigns c
      LEFT JOIN client_campaign_recipients r ON r."campaignId" = c.id AND r."companyId" = c."companyId"
      WHERE c."companyId" = ${companyId}
      GROUP BY c.id
      ORDER BY c."createdAt" DESC
      LIMIT 50`),
  )
  return rows.map((r) => ({
    id: Number(r.id),
    segment: r.segment as CampaignSegment,
    serviceName: (r.service_name as string | null) ?? null,
    channel: r.channel as CampaignChannel,
    status: String(r.status),
    scheduledAt: new Date(r.scheduled_at as string),
    recipientsCount: Number(r.recipients_count ?? 0),
    sent: Number(r.sent ?? 0),
    failed: Number(r.failed ?? 0),
    uncertain: Number(r.uncertain ?? 0),
    unsubscribed: Number(r.unsubscribed ?? 0),
    pending: Number(r.pending ?? 0),
    notRelaunched: Number(r.not_relaunched ?? 0),
    clicks: Number(r.clicks ?? 0),
    bookingsFromLink: Number(r.bookings_from_link ?? 0),
  }))
}

export async function getSmsBalanceFor(companyId: number): Promise<number> {
  return smsBalance(companyId)
}

/* ------------------------------ Liens publics ------------------------------ */

type RecipientRow = { id: number; companyId: number; email: string | null; phone: string | null }

/**
 * Retrouve le destinataire par sa référence PUIS vérifie le jeton avec le
 * companyId de CETTE ligne : un jeton émis pour un autre tenant ou un autre
 * usage est refusé. Aucune écriture.
 */
export async function resolveSignedRecipient(purpose: "u" | "c", ref: unknown, token: unknown): Promise<RecipientRow | null> {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || !isValidRef(ref) || typeof token !== "string") return null
  try {
    const row = rowsOf<RecipientRow>(
      await db.execute(sql`
        SELECT id, "companyId" AS "companyId", email, phone FROM client_campaign_recipients WHERE ref = ${ref} LIMIT 1`),
    )[0]
    if (!row) return null
    const companyId = Number(row.companyId)
    if (!verifyCampaignToken(purpose, companyId, ref, token, secret)) return null
    return { ...row, id: Number(row.id), companyId }
  } catch {
    return null
  }
}

export async function companyNameFor(companyId: number): Promise<string> {
  try {
    return (await getCompanyInfo(companyId))?.name ?? ""
  } catch {
    return ""
  }
}

/** Désinscription (POST uniquement) : e-mail ET téléphone du contact, pour toutes les campagnes du tenant. */
export async function unsubscribeSigned(ref: unknown, token: unknown): Promise<{ ok: true; companyName: string } | { ok: false }> {
  const r = await resolveSignedRecipient("u", ref, token)
  if (!r) return { ok: false }
  try {
    if (r.email) {
      await db.execute(sql`
        INSERT INTO client_campaign_unsubscribes ("companyId", channel, contact)
        VALUES (${r.companyId}, 'email', ${r.email}) ON CONFLICT ("companyId", channel, contact) DO NOTHING`)
    }
    if (r.phone) {
      await db.execute(sql`
        INSERT INTO client_campaign_unsubscribes ("companyId", channel, contact)
        VALUES (${r.companyId}, 'sms', ${r.phone}) ON CONFLICT ("companyId", channel, contact) DO NOTHING`)
    }
    return { ok: true, companyName: await companyNameFor(r.companyId) }
  } catch {
    console.error("[campaigns] unsubscribe_error", { recipientId: r.id })
    return { ok: false }
  }
}

/** Clic sur « Réserver » : premier clic enregistré, puis URL de réservation du tenant (jamais une URL reçue). */
export async function recordClickSigned(ref: unknown, token: unknown): Promise<string | null> {
  const r = await resolveSignedRecipient("c", ref, token)
  if (!r) return null
  try {
    await db.execute(sql`
      UPDATE client_campaign_recipients SET "clickedAt" = ${iso(new Date())}
      WHERE id = ${r.id} AND "companyId" = ${r.companyId} AND "clickedAt" IS NULL`)
  } catch {
    console.error("[campaigns] click_error", { recipientId: r.id })
  }
  const company = await getCompanyInfo(r.companyId).catch(() => null)
  if (!company) return null
  return humanReservationUrl(company.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
}
