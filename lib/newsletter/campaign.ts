/**
 * L109 — Orchestration d'un passage horaire de la newsletter.
 *
 * Appelée par le passage horaire existant `customer-subscription-emails` (aucun
 * cron ajouté, L81). Ne touche la base QUE le mercredi et le dimanche, de 10 h à
 * 18 h (heure de Paris). Ne lève jamais vers l'appelant (runScheduledNewsletter).
 */

import { createHash } from "node:crypto"
import { pickFreshNews, NEWS, type NewsItem } from "./news"
import { buildAudience, type AccountInput, type BetaLeadInput, type BlockReason, type ImportedInput } from "./recipients"
import { renderNewsletter, newsletterSubject, siteBaseUrl, type NewsletterItem } from "./template"
import type { NewsletterConfig, NewsletterSender, NewsletterSendResult } from "./send"
import { createUnsubscribeToken, normalizeEmail } from "./token"

/** Paliers de montée en charge : destinataires max par jour d'envoi (1er, 2e, 3e, puis suivants). */
export const RAMP = [20, 50, 100, 200] as const
export const FIRST_HOUR = 10
export const LAST_HOUR = 18
export const SEND_WEEKDAYS = [3, 0] as const // mercredi, dimanche

export type CampaignRow = {
  id: number
  sendDate: string
  subject: string
  newsIds: string[]
  items: NewsletterItem[]
  status: "sending" | "done"
}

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
  createCampaign(input: { sendDate: string; subject: string; newsIds: string[]; items: NewsletterItem[] }): Promise<CampaignRow | null>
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

export function isSendWindow(now: Date): boolean {
  const c = parisClock(now)
  return (SEND_WEEKDAYS as readonly number[]).includes(c.weekday) && c.hour >= FIRST_HOUR && c.hour <= LAST_HOUR
}

/** Libellé du prochain passage d'envoi (super-admin). */
export function nextSendLabel(now: Date): string {
  const c = parisClock(now)
  if (isSendWindow(now)) return "aujourd'hui, en cours jusqu'à 18 h"
  if ((SEND_WEEKDAYS as readonly number[]).includes(c.weekday) && c.hour < FIRST_HOUR) return "aujourd'hui, 10 h"
  for (let d = 1; d <= 7; d++) {
    const wd = (c.weekday + d) % 7
    if (wd === 3) return "mercredi, 10 h"
    if (wd === 0) return "dimanche, 10 h"
  }
  return "mercredi, 10 h"
}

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
  | { status: "skipped"; reason: "hors-fenetre" | "non-configure" | "suspendu" | "plafond-atteint" | "rien-de-nouveau" | "deja-envoye-aujourdhui" | "campagne-du-jour-terminee" }
  | { status: "sent"; campaignId: number; sent: number; failed: number; completed: boolean; paused: boolean }

export type TickDeps = {
  now: Date
  store: NewsletterStore
  sender: NewsletterSender
  config: NewsletterConfig
  news?: readonly NewsItem[]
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
  // 1. Hors fenêtre ou non configuré : AUCUN accès base.
  if (!isSendWindow(now)) return { status: "skipped", reason: "hors-fenetre" }
  if (!config.ready) return { status: "skipped", reason: "non-configure" }

  const settings = await store.getSettings()
  if (settings.paused) return { status: "skipped", reason: "suspendu" }

  const clock = parisClock(now)
  const sentToday = await store.countDeliveriesOnDay(clock.dayKey)
  const cap = dailyCap(await store.countSendDaysBefore(clock.dayKey))
  const budget = runBudget(cap - sentToday, clock.hour)
  if (budget <= 0) return { status: "skipped", reason: "plafond-atteint" }

  // 2. Le reste d'une campagne précédente part avant toute nouvelle campagne.
  let campaign: CampaignRow | null = (await store.listOpenCampaigns())[0] ?? null
  if (!campaign) {
    if (sentToday > 0) return { status: "skipped", reason: "deja-envoye-aujourdhui" }
    const fresh = pickFreshNews(await store.listSentNewsIds(), deps.news ?? NEWS, clock.dayKey)
    if (!fresh.shown.length) return { status: "skipped", reason: "rien-de-nouveau" }
    const items = fresh.shown.map((n) => ({ title: n.title, body: n.body }))
    campaign = await store.createCampaign({
      sendDate: clock.dayKey,
      subject: newsletterSubject(items),
      newsIds: fresh.all.map((n) => n.id),
      items,
    })
    if (!campaign) return { status: "skipped", reason: "campagne-du-jour-terminee" }
    await sendCopies(campaign, sender, deps.copyTo ?? [])
  }

  // 3. Destinataires recalculés à chaque passage (une désinscription compte tout de suite).
  const { recipients } = buildAudience(await store.loadAudience())
  const done = await store.listCampaignEmails(campaign.id)
  const pending = recipients.filter((r) => !done.has(r.email))
  const batch = pending.slice(0, budget)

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
    const message = renderNewsletter({
      items: campaign.items,
      firstName: r.firstName,
      kind: r.kind,
      source: r.source,
      unsubscribeUrl,
    })
    let result: NewsletterSendResult
    try {
      result = await sender({ to: r.email, ...message, unsubscribeUrl, idempotencyKey: idempotencyKeyFor(campaign.id, r.email) })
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

  let completed = !paused && !interrupted && pending.length <= batch.length
  // Jamais de fermeture sans un seul envoi abouti : les nouveautés seraient perdues sans que personne ne les reçoive.
  if (completed && !(await store.hasSuccessfulDelivery(campaign.id)) && (await store.countFailureStreak(campaign.id, null)) > 0) {
    await store.releaseFailedDeliveries(campaign.id)
    await store.pause(NO_SUCCESS_PAUSE_REASON)
    completed = false
    paused = true
  }
  if (completed) await store.completeCampaign(campaign.id)
  return { status: "sent", campaignId: campaign.id, sent, failed, completed, paused }
}

async function sendCopies(campaign: CampaignRow, sender: NewsletterSender, copyTo: string[]): Promise<void> {
  for (const raw of copyTo) {
    const email = normalizeEmail(raw)
    const unsubscribeUrl = unsubscribeUrlFor(email)
    if (!email || !unsubscribeUrl) continue
    const message = renderNewsletter({ items: campaign.items, firstName: null, kind: "account", source: null, unsubscribeUrl })
    await sender({
      to: email,
      ...message,
      subject: `[Copie] ${message.subject}`,
      unsubscribeUrl,
      idempotencyKey: `newsletter-copy-${idempotencyKeyFor(campaign.id, email)}`,
    })
  }
}

export function superAdminCopyList(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
}

/**
 * Point d'entrée du passage horaire. Hors mercredi/dimanche 10 h–18 h : retour
 * immédiat, sans même charger le module base. Ne lève jamais.
 */
export async function runScheduledNewsletter(now: Date = new Date()): Promise<TickResult | { status: "error" }> {
  if (!isSendWindow(now)) return { status: "skipped", reason: "hors-fenetre" }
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
