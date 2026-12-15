/**
 * L168 — Passage des relances, dans le cron horaire existant. Accès base et envoi
 * injectés (testable) ; les modules base ne sont chargés que dans le créneau.
 */
import { legalConfig } from "@/config/legal"
import { listNews } from "@/lib/newsletter/news"
import { parisClock, unsubscribeUrlFor } from "@/lib/newsletter/campaign"
import { siteBaseUrl } from "@/lib/newsletter/template"
import type { NewsletterConfig, NewsletterSender } from "@/lib/newsletter/send"
import { createFillToken } from "@/lib/newsletter/token"
import { marketingOrigin } from "@/lib/tenant-shared"
import { publicPageUrl } from "@/lib/super-admin/company-filters"
import { buildRelanceEmail, type RelanceLinks } from "./emails"
import { DAILY_CAP, dueRelance, firstNameOf, RELANCE_HOUR, RELANCE_WEEKDAYS, type Blocker, type Snapshot } from "./rules"

export interface RelanceStore {
  isSendingEnabled(): Promise<boolean>
  hasPlannedCampaign(dayKey: string): Promise<boolean>
  countSendsOnDay(dayKey: string): Promise<number>
  isBlocked(email: string): Promise<boolean>
  /** Un autre e-mail DetailFlow (ticket, 2/2, conseil, relance) est parti à cette adresse ce jour. */
  hadOtherEmail(email: string, dayKey: string): Promise<boolean>
  hasSendForCompany(companyId: number, dayKey: string): Promise<boolean>
  loadSnapshots(companyId?: number): Promise<Snapshot[]>
  countBookingsSince(companyId: number, since: Date): Promise<number>
  claimSend(input: { companyId: number; blocker: Blocker; rank: number; email: string; subject: string; dayKey: string }): Promise<number | null>
  finishSend(companyId: number, id: number, result: { ok: boolean; messageId?: string }): Promise<void>
  releaseSend(companyId: number, id: number): Promise<void>
}

export type RelanceDeps = {
  now: Date
  store: RelanceStore
  sender: NewsletterSender
  config: NewsletterConfig
  replyTo?: string
  minIntervalMs?: number
}

export type RelanceResult = { status: "skipped" | "done"; reason?: string; sent: number; failed: number }

function isRelanceDay(now: Date): boolean {
  return RELANCE_WEEKDAYS.includes(parisClock(now).weekday)
}

function addressOf(from: string): string {
  return from.match(/<([^>]+)>/)?.[1] ?? from.trim()
}

function linksFor(s: Snapshot, email: string, now: Date): RelanceLinks | null {
  const base = siteBaseUrl()
  const unsubscribeUrl = unsubscribeUrlFor(email, base)
  const token = createFillToken(s.companyId, now)
  if (!unsubscribeUrl || !token) return null
  const tenant = encodeURIComponent(s.slug)
  return {
    fillUrl: `${base}/api/relances/demande?t=${encodeURIComponent(token)}`,
    prestationsUrl: `${base}/admin/prestations?tenant=${tenant}`,
    hoursUrl: `${base}/admin/parametres?tab=hours&tenant=${tenant}`,
    pageUrl: publicPageUrl(s.slug, marketingOrigin(process.env.NEXT_PUBLIC_ROOT_DOMAIN)),
    adminUrl: `${base}/admin?tenant=${tenant}`,
    unsubscribeUrl,
  }
}

export async function runRelances(deps: RelanceDeps): Promise<RelanceResult> {
  const { now, store, config } = deps
  const skip = (reason: string): RelanceResult => ({ status: "skipped", reason, sent: 0, failed: 0 })
  const clock = parisClock(now)
  // Hors créneau : AUCUN accès base.
  if (!isRelanceDay(now) || clock.hour !== RELANCE_HOUR) return skip("hors-fenetre")
  const from = config.accountFrom ?? config.from
  if (!config.ready || !from) return skip("non-configure")
  if (!(await store.isSendingEnabled())) return skip("suspendu")
  if (await store.hasPlannedCampaign(clock.dayKey)) return skip("campagne-du-jour")

  let budget = DAILY_CAP - (await store.countSendsOnDay(clock.dayKey))
  let sent = 0
  let failed = 0
  let last = 0
  for (const s of await store.loadSnapshots()) {
    if (budget <= 0) break
    try {
      const due = dueRelance(s, now)
      if (!due || !s.ownerEmail) continue
      const email = s.ownerEmail.trim().toLowerCase()
      if ((await store.isBlocked(email)) || (await store.hadOtherEmail(email, clock.dayKey))) continue
      const links = linksFor(s, email, now)
      if (!links) continue
      const absent = due.blocker === "absent"
      const lastDay = parisClock(s.lastSeenAt).dayKey
      const newBookingCount = absent ? await store.countBookingsSince(s.companyId, s.lastSeenAt) : 0
      const news = absent ? listNews().filter((n) => !n.skipRelance && n.date > lastDay).slice(0, 2).map((n) => n.title) : []
      // « Il se passe des choses » sans rien à montrer serait faux : on passe au message du rang 2, sans le répéter ensuite.
      const rank = absent && due.rank === 1 && !newBookingCount && !news.length ? 2 : due.rank
      const message = buildRelanceEmail({ blocker: due.blocker, rank, firstName: firstNameOf(s.ownerName), links, newBookingCount, news, bookingOpen: s.bookingOpen })
      const id = await store.claimSend({ companyId: s.companyId, blocker: due.blocker, rank, email, subject: message.subject, dayKey: clock.dayKey })
      if (id === null) continue

      // Juste avant l'envoi : blocage levé, pause ou désinscription entre-temps → rien ne part.
      const [fresh] = await store.loadSnapshots(s.companyId)
      const again = fresh && dueRelance({ ...fresh, sends: fresh.sends.filter((x) => !(x.blocker === due.blocker && x.rank === rank)) }, now)
      if (again?.blocker !== due.blocker || again.rank !== due.rank || (await store.isBlocked(email))) {
        await store.releaseSend(s.companyId, id)
        continue
      }

      const wait = last + (deps.minIntervalMs ?? 0) - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      last = Date.now()
      budget--
      const result = await deps.sender({
        to: email,
        ...message,
        from: `Clément de DetailFlow <${addressOf(from)}>`,
        // Jamais nouveautes@ : la réponse (grille de prix) doit arriver quelque part.
        replyTo: deps.replyTo?.trim() || config.from || legalConfig.email,
        unsubscribeUrl: links.unsubscribeUrl,
        idempotencyKey: `relance-${s.companyId}-${due.blocker}-${rank}`,
      })
      if (result.ok) {
        sent++
        await store.finishSend(s.companyId, id, { ok: true, messageId: result.id })
      } else {
        failed++
        // Adresse refusée : on garde la ligne (pas de nouvel essai). Panne : on la rend.
        if (result.recipientError) await store.finishSend(s.companyId, id, { ok: false })
        else await store.releaseSend(s.companyId, id)
      }
    } catch {
      failed++
      console.error("[relances] échec", { companyId: s.companyId })
    }
  }
  return { status: "done", sent, failed }
}

/**
 * Une relance est partie ou doit partir aujourd'hui au gérant : son conseil du jour ne passe pas par e-mail.
 * Mêmes conditions que `runRelances`, sinon le conseil serait perdu sans rien à la place.
 * shortcut: au-delà de 20 relances dues le même matin, le conseil des suivantes saute aussi ; les classer si ça arrive.
 */
export async function relanceExpectedToday(companyId: number, now: Date, store?: RelanceStore, ready?: boolean): Promise<boolean> {
  if (!isRelanceDay(now)) return false
  const s = store ?? (await import("./store")).relanceStore
  const clock = parisClock(now)
  if (await s.hasSendForCompany(companyId, clock.dayKey)) return true
  if (clock.hour > RELANCE_HOUR) return false
  if (!(ready ?? (await import("@/lib/newsletter/send")).newsletterConfig().ready)) return false
  if (!(await s.isSendingEnabled()) || (await s.hasPlannedCampaign(clock.dayKey))) return false
  if ((await s.countSendsOnDay(clock.dayKey)) >= DAILY_CAP) return false
  const [snapshot] = await s.loadSnapshots(companyId)
  if (!snapshot?.ownerEmail || !dueRelance(snapshot, now)) return false
  return !(await s.isBlocked(snapshot.ownerEmail.trim().toLowerCase()))
}

/** Point d'entrée du cron : ne lève jamais. */
export async function runScheduledRelances(now: Date = new Date()): Promise<RelanceResult | { status: "error" }> {
  if (!isRelanceDay(now) || parisClock(now).hour !== RELANCE_HOUR) {
    return { status: "skipped", reason: "hors-fenetre", sent: 0, failed: 0 }
  }
  try {
    const [{ relanceStore }, send] = await Promise.all([import("./store"), import("@/lib/newsletter/send")])
    return await runRelances({
      now,
      store: relanceStore,
      sender: send.sendNewsletterEmail,
      config: send.newsletterConfig(),
      replyTo: process.env.RELANCE_REPLY_TO,
      minIntervalMs: 600,
    })
  } catch {
    console.error("[relances] passage en échec")
    return { status: "error" }
  }
}
