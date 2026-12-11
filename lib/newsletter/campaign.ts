/**
 * L109 — Orchestration d'un passage horaire de la newsletter.
 *
 * Appelée par le passage horaire existant `customer-subscription-emails` (aucun
 * cron ajouté, L81). Envoi régulier : chaque mardi de 10 h à 18 h (heure de Paris).
 * Seule exception : le premier envoi (aucune nouveauté encore envoyée) part le jour
 * même de l'activation avant 21 h, et son ticket « 2/2 » jusqu'à 22 h. Hors de ces
 * heures, aucun accès base. Ne lève jamais vers l'appelant (runScheduledNewsletter).
 */

import { createHash } from "node:crypto"
import { pickFreshNews, NEWS, type NewsItem } from "./news"
import { buildAudience, type AccountInput, type BetaLeadInput, type BlockReason, type ImportedInput } from "./recipients"
import { renderNewsletter, renderTicket, siteBaseUrl, ticketParts, type NewsletterItem } from "./template"
import { ADVICE_PACK, adviceSubject, adviceToItem, campaignToItem, pickAdvice, type AdviceEntry } from "./conseils"
import { newsletterSubject } from "./template"
import type { NewsletterConfig, NewsletterSender, NewsletterSendResult } from "./send"
import { createUnsubscribeToken, normalizeEmail } from "./token"

/** Paliers de montée en charge des PROSPECTS : destinataires max par jour d'envoi (1er, 2e, 3e, puis suivants). */
export const RAMP = [20, 50, 100, 200] as const
/** Comptes DetailFlow (relation client, faible volume) : plafond par jour d'envoi. */
export const ACCOUNT_DAILY_CAP = 500
/** Envois maximum par passage (60 s de fonction, 600 ms entre deux envois). */
export const RUN_MAX_SENDS = 90
/** Délai minimal entre le ticket 1/2 et le ticket 2/2 d'une même adresse. */
export const PART2_DELAY_MS = 30 * 60_000
export const FIRST_HOUR = 10
export const LAST_HOUR = 18
/** Premier envoi : démarrage jusqu'à 20 h 59, suite (ticket 2/2) jusqu'à 21 h 59. */
export const FIRST_SEND_LAST_HOUR = 20
export const CONTINUE_LAST_HOUR = 21
export const SEND_WEEKDAYS = [2] as const // mardi

export type CampaignRow = {
  id: number
  sendDate: string
  subject: string
  newsIds: string[]
  items: NewsletterItem[]
  status: "sending" | "done"
  /** L169 : absent = nouveautés (mardi). */
  kind?: CampaignKind
  /** L169 : conseil = identifiant du pack ; campagne = « S<id> » de la campagne planifiée. */
  adviceId?: string | null
}

export type CampaignKind = "nouveautes" | "conseil" | "campagne"

export type ScheduledCampaign = { id: number; subject: string; body: string; ctaLabel: string; ctaHref: string; sendOn: string }

export type Audience = {
  accounts: AccountInput[]
  betaLeads: BetaLeadInput[]
  imported: ImportedInput[]
  blocked: Map<string, BlockReason>
}

/** Accès base de la newsletter (implémenté par store.ts ; simulé dans les tests). */
export interface NewsletterStore {
  /** `since` : dernier changement du réglage (réactivation) ; les échecs antérieurs ne comptent plus. */
  getSettings(): Promise<{ paused: boolean; since?: Date | null }>
  /** Échecs d'affilée en fin de campagne (depuis le dernier succès et depuis `since`). */
  countFailureStreak(campaignId: number, since: Date | null): Promise<number>
  hasSuccessfulDelivery(campaignId: number): Promise<boolean>
  /** Rend toutes les adresses en échec d'une campagne qui n'a abouti à aucun envoi. */
  releaseFailedDeliveries(campaignId: number): Promise<void>
  countDeliveriesOnDay(dayKey: string): Promise<number>
  countSendDaysBefore(dayKey: string): Promise<number>
  listOpenCampaigns(): Promise<CampaignRow[]>
  listSentNewsIds(): Promise<string[]>
  /** Insère la campagne du jour ; null si une campagne existe déjà pour cette date (contrainte unique). */
  createCampaign(input: {
    sendDate: string
    subject: string
    newsIds: string[]
    items: NewsletterItem[]
    kind?: CampaignKind
    adviceId?: string
  }): Promise<CampaignRow | null>
  /** L169 (facultatifs pour les tests L109 ; toujours fournis par store.ts). Conseils déjà envoyés, du plus ancien au plus récent. */
  listSentAdviceIds?(): Promise<string[]>
  /** Campagne planifiée à envoyer ce jour (statut « scheduled »). */
  findDueScheduled?(dayKey: string): Promise<ScheduledCampaign | null>
  markScheduledSent?(id: number): Promise<void>
  /** Envois collectifs (livraisons non échouées, hors campagne `excludeCampaignId`) par adresse, du lundi au dimanche. */
  weekSendCounts?(fromDay: string, toDay: string, excludeCampaignId: number): Promise<Map<string, number>>
  completeCampaign(id: number): Promise<void>
  loadAudience(): Promise<Audience>
  listCampaignEmails(campaignId: number): Promise<Set<string>>
  /** Réserve l'envoi (contrainte unique campagne + adresse) ; null si déjà réservé. */
  claimDelivery(input: { campaignId: number; email: string; dayKey: string }): Promise<number | null>
  finishDelivery(id: number, result: { ok: boolean; messageId?: string }): Promise<void>
  /** Annule une réservation restée sans envoi réussi : l'adresse sera reprise après réactivation. */
  releaseDelivery(id: number): Promise<void>
  /** Suspend les envois (même réglage que le bouton du super-admin). */
  pause(reason: string): Promise<void>
  /** Ticket 2/2 : lignes « envoyées » (1/2 parti, 2/2 pas encore réservé) avec la date d'envoi du 1/2. */
  listPart2Pending(campaignId: number): Promise<{ id: number; email: string; sentAt: Date }[]>
  /** Réserve le ticket 2/2 d'une ligne ; false si un autre passage l'a déjà réservé. */
  claimPart2(deliveryId: number): Promise<boolean>
  finishPart2(deliveryId: number, messageId?: string): Promise<void>
}

/** Échecs d'envoi d'affilée au-delà desquels le passage s'arrête et suspend les envois (domaine non vérifié, clé invalide…). */
export const MAX_CONSECUTIVE_FAILURES = 3
export const FAILURE_PAUSE_REASON =
  "Arrêt automatique : 3 envois d'affilée refusés par le service d'e-mails. Vérifiez le domaine d'envoi et la clé, puis réactivez."
/**
 * Refus « propres à l'adresse » (422) d'affilée au-delà desquels on soupçonne une cause globale (en-tête, contenu,
 * expéditeur) : le passage s'arrête et suspend. Les adresses refusées restent en échec (jamais rendues), donc après
 * réactivation le passage avance : pas de boucle suspension → réactivation → suspension sur les mêmes adresses.
 */
export const MAX_CONSECUTIVE_RECIPIENT_REFUSALS = 5
export const RECIPIENT_PAUSE_REASON =
  "Arrêt automatique : 5 adresses d'affilée refusées par le service d'e-mails. Vérifiez le contenu et l'adresse d'envoi, puis réactivez."

export const NO_SUCCESS_PAUSE_REASON =
  "Arrêt automatique : aucun e-mail de cette campagne n'est parti. Vérifiez le contenu, le domaine et l'adresse d'envoi, puis réactivez."

export type ParisClock = { weekday: number; hour: number; dayKey: string }

export function parisClock(now: Date): ParisClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday)
  return { weekday, hour: Number(parts.hour), dayKey: `${parts.year}-${parts.month}-${parts.day}` }
}

/** Fenêtre d'envoi régulier : mardi de 10 h à 18 h 59 (heure de Paris). */
export function isSendWindow(now: Date): boolean {
  const c = parisClock(now)
  return (SEND_WEEKDAYS as readonly number[]).includes(c.weekday) && c.hour >= FIRST_HOUR && c.hour <= LAST_HOUR
}

/** L169 — Fenêtre du conseil de la semaine : jeudi de 10 h à 18 h 59 (heure de Paris). */
export function isAdviceWindow(now: Date): boolean {
  const c = parisClock(now)
  return c.weekday === 4 && c.hour >= FIRST_HOUR && c.hour <= LAST_HOUR
}

/** L169 — Au plus 2 e-mails collectifs par semaine (lundi–dimanche, Paris) et par adresse. */
export const MAX_WEEKLY_COLLECTIVE = 2

/** Lundi et dimanche (AAAA-MM-JJ) de la semaine du jour donné. */
export function weekBounds(dayKey: string): { from: string; to: string } {
  const d = new Date(`${dayKey}T12:00:00Z`)
  const back = (d.getUTCDay() + 6) % 7
  const iso = (offset: number) => new Date(d.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
  return { from: iso(-back), to: iso(6 - back) }
}

/** Heures où un passage peut agir (régulier, premier envoi ou ticket 2/2) ; le passage tranche ensuite. */
export function isCandidateWindow(now: Date): boolean {
  const c = parisClock(now)
  return isSendWindow(now) || (c.hour >= FIRST_HOUR && c.hour <= CONTINUE_LAST_HOUR)
}

/** Libellé du prochain passage d'envoi (super-admin). `firstPending` : aucune nouveauté encore envoyée. */
export function nextSendLabel(now: Date, firstPending = false): string {
  const c = parisClock(now)
  if (firstPending) {
    if (c.hour < FIRST_HOUR) return "aujourd'hui, 10 h (premier envoi)"
    if (c.hour <= FIRST_SEND_LAST_HOUR) return "aujourd'hui, au prochain passage (premier envoi)"
    return "demain, 10 h (premier envoi)"
  }
  const tuesday = (SEND_WEEKDAYS as readonly number[]).includes(c.weekday)
  if (isSendWindow(now)) return "aujourd'hui, en cours jusqu'à 18 h"
  if (tuesday && c.hour < FIRST_HOUR) return "aujourd'hui (mardi), 10 h"
  return "mardi, 10 h"
}

/** Palier PROSPECTS du jour d'envoi. */
export function dailyCap(priorSendDays: number): number {
  return RAMP[Math.min(Math.max(priorSendDays, 0), RAMP.length - 1)]
}

/** Part du plafond du jour pour ce passage : étalement sur les passages restants jusqu'à 18 h. */
export function runBudget(remainingToday: number, hour: number): number {
  if (remainingToday <= 0) return 0
  const runsLeft = Math.max(1, LAST_HOUR - hour + 1)
  return Math.ceil(remainingToday / runsLeft)
}

export function idempotencyKeyFor(campaignId: number, email: string): string {
  return `newsletter-${campaignId}-${createHash("sha256").update(normalizeEmail(email)).digest("hex").slice(0, 32)}`
}

export function unsubscribeUrlFor(email: string, baseUrl = siteBaseUrl()): string | null {
  const token = createUnsubscribeToken(email)
  return token ? `${baseUrl}/api/newsletter/unsubscribe?t=${encodeURIComponent(token)}` : null
}

export type TickResult =
  | { status: "skipped"; reason: "hors-fenetre" | "non-configure" | "suspendu" | "plafond-atteint" | "rien-de-nouveau" | "deja-envoye-aujourdhui" | "campagne-du-jour-terminee" | "plus-de-conseil" }
  | { status: "sent"; campaignId: number; sent: number; failed: number; completed: boolean; paused: boolean; part2Sent: number }

export type TickDeps = {
  now: Date
  store: NewsletterStore
  sender: NewsletterSender
  config: NewsletterConfig
  news?: readonly NewsItem[]
  /** L169 : pack de conseils (tests). */
  advice?: readonly AdviceEntry[]
  /** Adresses qui reçoivent une copie de chaque campagne (SUPER_ADMIN_EMAILS). */
  copyTo?: string[]
  /** Délai minimal entre deux envois (limite de débit du service d'e-mails) ; 0 dans les tests. */
  minIntervalMs?: number
}

/** Délai par défaut entre deux envois : reste sous la limite de 2 requêtes par seconde de Resend. */
export const SEND_INTERVAL_MS = 600

function pacer(minIntervalMs: number): () => Promise<void> {
  let last = 0
  return async () => {
    if (minIntervalMs <= 0) return
    const wait = last + minIntervalMs - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    last = Date.now()
  }
}

export async function runNewsletterTick(deps: TickDeps): Promise<TickResult> {
  const { now, store, config } = deps
  const pace = pacer(deps.minIntervalMs ?? 0)
  const sender: NewsletterSender = async (message) => {
    await pace()
    return deps.sender(message)
  }
  // 1. Hors des heures possibles ou non configuré : AUCUN accès base.
  const clock = parisClock(now)
  const regular = isSendWindow(now)
  if (!isCandidateWindow(now)) return { status: "skipped", reason: "hors-fenetre" }
  if (!config.ready) return { status: "skipped", reason: "non-configure" }

  const settings = await store.getSettings()
  if (settings.paused) return { status: "skipped", reason: "suspendu" }

  let campaign: CampaignRow | null = (await store.listOpenCampaigns())[0] ?? null
  // L169 : jeudi 10 h–18 h = conseil de la semaine (seulement une fois les nouveautés lancées : le premier envoi garde la priorité).
  const sentNewsIds = campaign ? [] : await store.listSentNewsIds()
  const adviceDay = !campaign && isAdviceWindow(now) && sentNewsIds.length > 0
  // L169 : autre jour, 10 h–18 h : campagne planifiée à cette date (jamais le mardi ni le jeudi, voir validateCampaignInput).
  const dayWindow = clock.hour >= FIRST_HOUR && clock.hour <= LAST_HOUR
  const due = !campaign && !regular && !adviceDay && dayWindow ? ((await store.findDueScheduled?.(clock.dayKey)) ?? null) : null
  if (!regular && !adviceDay && !due) {
    // Hors mardi/jeudi : seulement le premier envoi (avant 21 h) ou la suite d'une campagne ouverte le jour même (ticket 2/2).
    const allowed = campaign
      ? campaign.sendDate === clock.dayKey || isAdviceWindow(now)
      : clock.hour <= FIRST_SEND_LAST_HOUR && sentNewsIds.length === 0
    if (!allowed) return { status: "skipped", reason: "hors-fenetre" }
  }

  const sentToday = await store.countDeliveriesOnDay(clock.dayKey)
  const accountRoom = ACCOUNT_DAILY_CAP - sentToday
  const prospectRoom = dailyCap(await store.countSendDaysBefore(clock.dayKey)) - sentToday
  const hasPart2 = campaign ? ticketParts(campaign.items).length > 1 : false
  if (Math.max(accountRoom, prospectRoom) <= 0 && !hasPart2) return { status: "skipped", reason: "plafond-atteint" }

  // 2. Le reste d'une campagne précédente part avant toute nouvelle campagne.
  if (!campaign) {
    if (sentToday > 0) return { status: "skipped", reason: "deja-envoye-aujourdhui" }
    if (adviceDay) {
      const advice = pickAdvice((await store.listSentAdviceIds?.()) ?? [], deps.advice ?? ADVICE_PACK)
      // Stock vide ou non relu : aucun envoi (l'alerte est affichée dans Super-admin › Nouveautés).
      if (!advice) return { status: "skipped", reason: "plus-de-conseil" }
      campaign = await store.createCampaign({
        sendDate: clock.dayKey,
        subject: adviceSubject(advice),
        newsIds: [],
        items: [adviceToItem(advice)],
        kind: "conseil",
        adviceId: advice.id,
      })
    } else if (due) {
      campaign = await store.createCampaign({
        sendDate: clock.dayKey,
        subject: due.subject,
        newsIds: [],
        items: [campaignToItem(due)],
        kind: "campagne",
        adviceId: `S${due.id}`,
      })
      // Créée (ou déjà créée par un passage coupé) : la campagne planifiée ne repart jamais.
      await store.markScheduledSent?.(due.id)
    } else {
      const fresh = pickFreshNews(sentNewsIds, deps.news ?? NEWS)
      if (!fresh.shown.length) return { status: "skipped", reason: "rien-de-nouveau" }
      const items: NewsletterItem[] = fresh.shown.map((n) => ({
        title: n.title,
        body: n.body,
        section: n.section,
        kind: n.kind,
        where: n.where,
        href: n.href,
        cta: n.cta,
      }))
      campaign = await store.createCampaign({
        sendDate: clock.dayKey,
        subject: newsletterSubject(items),
        newsIds: fresh.all.map((n) => n.id),
        items,
      })
    }
    if (!campaign) return { status: "skipped", reason: "campagne-du-jour-terminee" }
    await sendCopies(campaign, sender, deps.copyTo ?? [], now)
  }
  const parts = ticketParts(campaign.items)
  const collective = campaign.kind === "conseil" || campaign.kind === "campagne"

  // 3. Destinataires recalculés à chaque passage (une désinscription compte tout de suite).
  // Les prospects exigent NEWSLETTER_FROM ; sans elle, seuls les comptes sont servis.
  // Conseil et campagne : comptes uniquement.
  const { recipients } = buildAudience(await store.loadAudience())
  const eligible = recipients.filter((r) => (r.kind === "account" || (!collective && Boolean(config.from))))
  const done = await store.listCampaignEmails(campaign.id)
  // L169 : plafond de 2 e-mails collectifs par semaine et par adresse ; l'adresse sautée n'est pas rattrapée.
  const week = weekBounds(clock.dayKey)
  const weekCounts = (await store.weekSendCounts?.(week.from, week.to, campaign.id)) ?? new Map<string, number>()
  const pending = eligible.filter((r) => !done.has(r.email) && (weekCounts.get(r.email) ?? 0) < MAX_WEEKLY_COLLECTIVE)
  const pendingAccounts = pending.filter((r) => r.kind === "account")
  // Comptes d'abord (plafond 500, un passage = au plus RUN_MAX_SENDS) ; prospects ensuite, par paliers étalés sur la journée.
  const batch = pendingAccounts.length
    ? pendingAccounts.slice(0, Math.max(0, Math.min(accountRoom, RUN_MAX_SENDS)))
    : pending.slice(0, runBudget(prospectRoom, clock.hour))

  let sent = 0
  let failed = 0
  // Les compteurs reprennent la série d'échecs des passages précédents : au premier palier un passage ne compte
  // que 2 ou 3 adresses, les seuils ne seraient sinon jamais atteints.
  const priorStreak = await store.countFailureStreak(campaign.id, settings.since ?? null)
  let consecutiveFailures = priorStreak
  let consecutiveRefusals = priorStreak
  let paused = false
  let interrupted = false
  const failedThisRun: number[] = []
  for (const r of batch) {
    const unsubscribeUrl = unsubscribeUrlFor(r.email)
    if (!unsubscribeUrl) {
      // Lien de désinscription impossible à signer : rien ne part et la campagne reste ouverte (nouveautés gardées).
      interrupted = true
      break
    }
    // Au plus un envoi : une coupure entre la réservation et l'envoi laisse la ligne « en cours » ; elle n'est
    // jamais renvoyée (risque d'e-mail perdu préféré au doublon) et compte « en échec » dans le journal.
    const deliveryId = await store.claimDelivery({ campaignId: campaign.id, email: r.email, dayKey: clock.dayKey })
    if (deliveryId === null) continue
    const message = renderCampaignMessage(campaign, parts, 1, {
      kind: r.kind,
      source: r.source,
      unsubscribeUrl,
      companyName: r.companyName ?? null,
      now,
    })
    let result: NewsletterSendResult
    try {
      result = await sender({
        to: r.email,
        ...message,
        kind: r.kind,
        unsubscribeUrl,
        idempotencyKey: idempotencyKeyFor(campaign.id, r.email),
      })
    } catch (e) {
      // Exception de l'envoyeur : traitée comme un échec (la ligne ne reste jamais « en cours »).
      result = { ok: false, error: e instanceof Error ? e.message : "erreur inconnue" }
    }
    try {
      await store.finishDelivery(deliveryId, { ok: result.ok, messageId: result.id })
    } catch (e) {
      // L'e-mail est parti (ou non) : la ligne reste « en cours », jamais renvoyée (pas de doublon). On le trace.
      console.error("[newsletter] finishDelivery a échoué", { deliveryId, ok: result.ok, error: e instanceof Error ? e.message : e })
    }
    if (result.ok) {
      sent++
      consecutiveFailures = 0
      consecutiveRefusals = 0
      continue
    }
    failed++
    // Adresse refusée par Resend : reste en échec (jamais retentée) et ne compte pas pour l'arrêt « panne générale ».
    // Mais 5 refus d'affilée trahissent une cause globale : arrêt et suspension, campagne gardée ouverte.
    if (result.recipientError) {
      consecutiveRefusals++
      if (consecutiveRefusals >= MAX_CONSECUTIVE_RECIPIENT_REFUSALS) {
        for (const id of failedThisRun) await store.releaseDelivery(id)
        await store.pause(RECIPIENT_PAUSE_REASON)
        paused = true
        break
      }
      continue
    }
    consecutiveRefusals = 0
    consecutiveFailures++
    failedThisRun.push(deliveryId)
    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      // Panne générale probable : on suspend, et les adresses en échec de ce passage seront reprises
      // après réactivation (la campagne reste ouverte, ses nouveautés ne sont pas perdues).
      for (const id of failedThisRun) await store.releaseDelivery(id)
      await store.pause(FAILURE_PAUSE_REASON)
      paused = true
      break
    }
  }

  // 4. Ticket « 2/2 » : seulement aux adresses dont le 1/2 date d'au moins 30 minutes et qui sont toujours dans
  // l'audience (désinscrit ou rebond entre-temps : rien). Réservation atomique : jamais deux fois la même adresse.
  let part2Sent = 0
  let part2Left = 0
  if (parts.length > 1 && !paused && !interrupted) {
    const inAudience = new Map(eligible.map((r) => [r.email, r]))
    const queue = (await store.listPart2Pending(campaign.id)).filter((row) => inAudience.has(row.email))
    const cutoff = now.getTime() - PART2_DELAY_MS
    let attempts = batch.length
    for (const row of queue) {
      const r = inAudience.get(row.email)!
      const unsubscribeUrl = unsubscribeUrlFor(r.email)
      if (row.sentAt.getTime() > cutoff || attempts >= RUN_MAX_SENDS || !unsubscribeUrl) {
        part2Left++
        continue
      }
      if (!(await store.claimPart2(row.id))) continue
      attempts++
      const message = renderCampaignMessage(campaign, parts, 2, {
        kind: r.kind,
        source: r.source,
        unsubscribeUrl,
        companyName: r.companyName ?? null,
        now,
      })
      let result: NewsletterSendResult
      try {
        result = await sender({
          to: r.email,
          ...message,
          kind: r.kind,
          unsubscribeUrl,
          idempotencyKey: `${idempotencyKeyFor(campaign.id, r.email)}-p2`,
        })
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : "erreur inconnue" }
      }
      // Jamais retenté (pas de doublon) : un 2/2 en échec est seulement tracé.
      if (result.ok) {
        part2Sent++
        try {
          await store.finishPart2(row.id, result.id)
        } catch (e) {
          console.error("[newsletter] finishPart2 a échoué", { deliveryId: row.id, error: e instanceof Error ? e.message : e })
        }
      } else {
        console.error("[newsletter] ticket 2/2 refusé", { deliveryId: row.id, error: result.error })
      }
    }
  }

  let completed = !paused && !interrupted && pending.length <= batch.length && part2Left === 0
  // Jamais de fermeture sans un seul envoi abouti : les nouveautés seraient perdues sans que personne ne les reçoive.
  if (completed && !(await store.hasSuccessfulDelivery(campaign.id)) && (await store.countFailureStreak(campaign.id, null)) > 0) {
    await store.releaseFailedDeliveries(campaign.id)
    await store.pause(NO_SUCCESS_PAUSE_REASON)
    completed = false
    paused = true
  }
  if (completed) await store.completeCampaign(campaign.id)
  return { status: "sent", campaignId: campaign.id, sent, failed, completed, paused, part2Sent }
}

/** Rendu du ticket `index` (1-based) selon le type de campagne : nouveautés (mardi), conseil (jeudi) ou campagne. */
function renderCampaignMessage(
  campaign: CampaignRow,
  parts: NewsletterItem[][],
  index: number,
  who: { kind: "account" | "prospect"; source: string | null; unsubscribeUrl: string; companyName: string | null; now: Date },
) {
  if (campaign.kind === "conseil" || campaign.kind === "campagne") {
    return renderTicket({
      type: campaign.kind,
      item: campaign.items[0],
      subject: campaign.subject,
      unsubscribeUrl: who.unsubscribeUrl,
      reportNumber: campaign.id,
      date: who.now,
      companyName: who.companyName,
    })
  }
  return renderNewsletter({
    items: parts[index - 1],
    kind: who.kind,
    source: who.source,
    unsubscribeUrl: who.unsubscribeUrl,
    reportNumber: campaign.id,
    date: who.now,
    companyName: who.companyName,
    part: { index, total: parts.length },
  })
}

/** Une copie par ticket (1/2 et 2/2) pour chaque adresse de SUPER_ADMIN_EMAILS. */
async function sendCopies(campaign: CampaignRow, sender: NewsletterSender, copyTo: string[], now: Date): Promise<void> {
  const parts = ticketParts(campaign.items)
  for (const raw of copyTo) {
    const email = normalizeEmail(raw)
    const unsubscribeUrl = unsubscribeUrlFor(email)
    if (!email || !unsubscribeUrl) continue
    for (const [i] of parts.entries()) {
      const message = renderCampaignMessage(campaign, parts, i + 1, {
        kind: "account",
        source: null,
        unsubscribeUrl,
        companyName: null,
        now,
      })
      await sender({
        to: email,
        ...message,
        kind: "account",
        subject: `[Copie] ${message.subject}`,
        unsubscribeUrl,
        idempotencyKey: `newsletter-copy-${idempotencyKeyFor(campaign.id, email)}${i ? `-p${i + 1}` : ""}`,
      })
    }
  }
}

export function superAdminCopyList(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
}

/**
 * Point d'entrée du passage horaire. Hors 10 h–21 h (Paris) : retour immédiat, sans
 * même charger le module base. Ne lève jamais.
 */
export async function runScheduledNewsletter(now: Date = new Date()): Promise<TickResult | { status: "error" }> {
  if (!isCandidateWindow(now)) return { status: "skipped", reason: "hors-fenetre" }
  try {
    const [{ newsletterStore }, send] = await Promise.all([import("./store"), import("./send")])
    return await runNewsletterTick({
      now,
      store: newsletterStore,
      sender: send.sendNewsletterEmail,
      config: send.newsletterConfig(),
      copyTo: superAdminCopyList(),
      minIntervalMs: SEND_INTERVAL_MS,
    })
  } catch (error) {
    console.error("[newsletter] passage en échec", { code: (error as { code?: string })?.code ?? "unknown" })
    return { status: "error" }
  }
}
