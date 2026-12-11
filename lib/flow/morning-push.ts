import "server-only"

/**
 * L156 — notification du matin « N propositions de Flow à valider » : une par jour au plus, entre 9 h et 12 h,
 * aux OWNER / ADMIN, désactivable, rien en pause ni à zéro. Aucune donnée de client dans le texte. Ne lève jamais.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { canUseFeature } from "@/lib/licensing/enforce"
import { showFlow } from "@/lib/admin/nav"
import { localHourInTz, todayInTz } from "@/lib/flow/automation/rules"
import { rowsOf } from "@/lib/flow/automation/store"
import { agentSchemaReady, isPaused } from "@/lib/flow/agent/settings-store"
import { claimDelivery, hasDelivery, isMissingPushTable, listManagerRecipients, removeSubscriptionById, type PushRecipient } from "@/lib/push/store"
import { getVapidConfig, sendWebPush, type VapidConfig } from "@/lib/push/web-push"

export const MORNING_FROM = 9
export const MORNING_TO = 12
export const MORNING_TYPE = "flow_proposals" as const

export type MorningCompany = { id: number; timezone: string; customSiteKey?: string | null }

export type MorningDeps = {
  enabled: () => boolean
  vapid: () => VapidConfig | null
  /** Entreprises actives ayant au moins un appareil abonné. */
  companies: () => Promise<MorningCompany[]>
  allowed: (companyId: number) => Promise<boolean>
  paused: (companyId: number) => Promise<boolean>
  recipients: (companyId: number) => Promise<PushRecipient[]>
  alreadySent: (companyId: number, key: string) => Promise<boolean>
  claim: (companyId: number, key: string) => Promise<boolean>
  count: (companyId: number, now: Date) => Promise<number>
  send: (r: PushRecipient, payload: unknown, vapid: VapidConfig) => Promise<{ status: number }>
  remove: (companyId: number, id: number) => Promise<void>
}

export const morningText = (n: number) => (n > 1 ? `${n} propositions de Flow à valider` : "1 proposition de Flow à valider")

const realDeps: MorningDeps = {
  enabled: () => notificationsRuntimeEnabled(),
  vapid: () => getVapidConfig(),
  async companies() {
    if (!(await agentSchemaReady())) return []
    const res = await db.execute(sql`
      SELECT c.id, c.timezone, c."customSiteKey" FROM companies c
      WHERE c.status IN ('BETA', 'ACTIVE') AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p."companyId" = c.id)
      ORDER BY c.id`)
    return rowsOf<MorningCompany>(res).map((r) => ({ id: Number(r.id), timezone: r.timezone, customSiteKey: r.customSiteKey }))
  },
  allowed: (companyId) => canUseFeature(companyId, "flow").catch(() => false),
  paused: (companyId) => isPaused(companyId),
  recipients: listManagerRecipients,
  alreadySent: hasDelivery,
  claim: claimDelivery,
  // Chargé à la demande : les propositions tirent les moteurs d'envoi, inutiles au chargement du cron.
  count: async (companyId, now) => (await (await import("./proposals")).listProposals(companyId, now)).length,
  send: (r, payload, vapid) => sendWebPush({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }, payload, vapid),
  remove: removeSubscriptionById,
}

export async function runMorningPush(now: Date, deadline = Infinity, deps: MorningDeps = realDeps): Promise<{ ran: boolean; sent: number }> {
  const vapid = deps.enabled() ? deps.vapid() : null
  if (!vapid) return { ran: false, sent: 0 }
  let sent = 0
  let companies: MorningCompany[]
  try {
    companies = await deps.companies()
  } catch (e) {
    if (!isMissingPushTable(e)) console.error("[flow] morning_push_error")
    return { ran: false, sent: 0 }
  }
  for (const c of companies) {
    if (Date.now() >= deadline) break
    try {
      // Sans Flow dans son espace, le lien mènerait à une page introuvable.
      if (!showFlow({ customSiteKey: c.customSiteKey ?? null })) continue
      const hour = localHourInTz(now, c.timezone)
      if (hour < MORNING_FROM || hour >= MORNING_TO) continue
      const key = `flow_morning:${todayInTz(now, c.timezone)}`
      if (await deps.alreadySent(c.id, key)) continue
      if (!(await deps.allowed(c.id)) || (await deps.paused(c.id))) continue
      const recipients = (await deps.recipients(c.id)).filter((r) => !r.disabledTypes.includes(MORNING_TYPE))
      if (recipients.length === 0) continue
      const n = await deps.count(c.id, now)
      if (n === 0 || !(await deps.claim(c.id, key))) continue
      const message = { title: morningText(n), body: "Ouvrez Flow pour les valider.", url: "/admin/flow", tag: "flow-morning" }
      await Promise.allSettled(
        recipients.map(async (r) => {
          const { status } = await deps.send(r, message, vapid)
          if (status === 404 || status === 410) await deps.remove(c.id, r.id)
        }),
      )
      sent += 1
    } catch {
      console.error("[flow] morning_push_error", { companyId: c.id })
    }
  }
  return { ran: true, sent }
}
