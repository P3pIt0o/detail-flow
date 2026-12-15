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
import { pickFreshNews, type NewsItem } from "./news"
import { buildAudience, type AccountInput, type BetaLeadInput, type BlockReason, type ImportedInput, type Recipient } from "./recipients"
import { renderNewsletter, renderTicket, siteBaseUrl, ticketParts, type FormationStepLine, type NewsletterItem } from "./template"
import { ADVICE_PACK, adviceToItem, campaignToItem, pickAdvice, type AdviceEntry } from "./conseils"
import { newsletterSubject } from "./template"
import type { NewsletterConfig, NewsletterSender, NewsletterSendResult } from "./send"
import { createUnsubscribeToken, normalizeEmail } from "./token"
import { blogToItem, isoWeekKey, weeklyNewsToItem, type WeeklyNewsRecord } from "@/lib/platform-content/weekly-news"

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
  /** L169 : nouveautés = conseil de la semaine du ticket (identifiant du pack) ; campagne = « S<id> » de la campagne planifiée. */
  adviceId?: string | null
}

export type CampaignKind = "nouveautes" | "campagne"

export type ScheduledCampaign = { id: number; subject: string; body: string; ctaLabel: string; ctaHref: string; sendOn: string }

export type Audience = {
  /** `companyId` : droits de la formule (bloc « Flow s'occupe de ça »). */
  accounts: (AccountInput & { companyId?: number })[]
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
  /** Un ticket « nouveautés » existe à cette date, même terminé. */
  hasTicketOn?(dayKey: string): Promise<boolean>
  /** La plus ancienne campagne planifiée arrivée à date (statut « scheduled », `sendOn` ≤ jour). */
  findDueScheduled?(dayKey: string): Promise<ScheduledCampaign | null>
  /** Réserve la campagne planifiée ; false si annulée ou déjà prise entre-temps. */
  claimScheduled?(id: number): Promise<boolean>
  releaseScheduled?(id: number): Promise<void>
  /** Offres partenaires visibles avec un code ; vide si la boutique est indisponible. */
  listPartnerOffers?(dayKey: string): Promise<{ partnerName: string; name: string; promoCode: string; url: string }[]>
  /** L187 : actu « prête » de la semaine ISO donnée (contenu de la plateforme, sans tenant) ; null si aucune. */
  getReadyWeeklyNews?(week: string): Promise<WeeklyNewsRecord | null>
  /** L187 : l'actu est passée dans la campagne du jour (statut « envoyee »). */
  markWeeklyNewsSent?(id: number): Promise<void>
  /** L187 : dernier article publié du blog de la plateforme dans les 7 derniers jours ; null si aucun. */
  getRecentBlogPost?(now: Date): Promise<{ title: string; slug: string } | null>
  canUseFeature?(companyId: number, key: "flow" | "expense_management"): Promise<boolean>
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

/** L169 — Au plus 2 e-mails collectifs par semaine (lundi–dimanche, Paris) et par adresse. */
export const MAX_WEEKLY_COLLECTIVE = 2
export const MAX_PARTNER_OFFERS = 3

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
  | { status: "skipped"; reason: "hors-fenetre" | "non-configure" | "suspendu" | "plafond-atteint" | "rien-de-nouveau" | "deja-envoye-aujourdhui" | "campagne-du-jour-terminee" }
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
  /** L175 : prochaine étape de formation par adresse (absent : aucune ligne). */
  formationSteps?: FormationLookup
}

export type FormationLookup = (emails: string[]) => Promise<Map<string, FormationStepLine>>

/** L175 : la ligne est un bonus ; si la lecture échoue (migration pas encore appliquée), le Ticket part sans elle. */
export async function loadFormationLines(lookup: FormationLookup | undefined, emails: string[]): Promise<Map<string, FormationStepLine>> {
  if (!lookup || emails.length === 0) return new Map()
  try {
    return await lookup(emails)
  } catch (error) {
    console.error("[newsletter] progression de formation illisible", { code: (error as { code?: string })?.code ?? "unknown" })
    return new Map()
  }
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

  const open = await store.listOpenCampaigns()
  let audience: Audience | null = null
  let allRecipients: Recipient[] = []
  const loadRecipients = async () => {
    if (!audience) {
      audience = await store.loadAudience()
      allRecipients = buildAudience(audience).recipients
    }
    return allRecipients
  }
  const week = weekBounds(clock.dayKey)
  const weekCountsFor = async (excludeId: number) =>
    (await store.weekSendCounts?.(week.from, week.to, excludeId)) ?? new Map<string, number>()
  // Ticket du jour déjà là : un ancien ticket déjà distribué ne sert plus de nouveau compte (il est périmé).
  const ticketToday = Boolean(await store.hasTicketOn?.(clock.dayKey))
  const outdated = async (c: CampaignRow) =>
    ticketToday && c.sendDate !== clock.dayKey && c.kind !== "campagne" && (await store.hasSuccessfulDelivery(c.id))
  const hasAccountWork = async (c: CampaignRow) => {
    const accounts = (await loadRecipients()).filter((r) => r.kind === "account")
    const done = await store.listCampaignEmails(c.id)
    const counts = await weekCountsFor(c.id)
    if (!(await outdated(c)) && accounts.some((r) => !done.has(r.email) && (counts.get(r.email) ?? 0) < MAX_WEEKLY_COLLECTIVE)) return true
    if (ticketParts(newsRows(c.items)).length < 2) return false
    const emails = new Set(accounts.map((r) => r.email))
    return (await store.listPart2Pending(c.id)).some(
      (row) => emails.has(row.email) && (counts.get(row.email) ?? 0) + 1 < MAX_WEEKLY_COLLECTIVE,
    )
  }

  // 2. Le reste d'une campagne précédente part tant qu'il reste des comptes à servir, la campagne du jour d'abord.
  // Hors mardi, seule une campagne ouverte le jour même se poursuit.
  const resumable = open.filter((c) => regular || c.sendDate === clock.dayKey)
  const withAccountWork = async (onlyNeverSent = false) => {
    const todayFirst = [...resumable].sort((a, b) => Number(b.sendDate === clock.dayKey) - Number(a.sendDate === clock.dayKey))
    for (const c of todayFirst) {
      if (onlyNeverSent && (await store.hasSuccessfulDelivery(c.id))) continue
      if (await hasAccountWork(c)) return c
    }
    return null
  }

  const sentToday = await store.countDeliveriesOnDay(clock.dayKey)
  // Mardi sans ticket du jour ni envoi : le ticket de la semaine passe avant les reliquats d'une campagne déjà
  // distribuée (nouvel inscrit, compte sauté, prospects). Une campagne dont rien n'est parti reste prioritaire.
  const ticketDue = regular && sentToday === 0 && !open.some((c) => c.sendDate === clock.dayKey)
  let campaign: CampaignRow | null = await withAccountWork(ticketDue)
  const accountRoom = ACCOUNT_DAILY_CAP - sentToday
  const prospectRoom = dailyCap(await store.countSendDaysBefore(clock.dayKey)) - sentToday
  let created = false

  if (!campaign) {
    let nothing: TickResult = { status: "skipped", reason: "hors-fenetre" }
    const dayWindow = clock.hour >= FIRST_HOUR && clock.hour <= LAST_HOUR
    // Hors mardi : campagne planifiée arrivée à date (10 h–18 h), sinon le seul premier envoi (avant 21 h).
    const due = !regular && dayWindow ? ((await store.findDueScheduled?.(clock.dayKey)) ?? null) : null
    const sentNewsIds = due ? [] : await store.listSentNewsIds()
    const firstSend = !regular && !due && !open.length && sentNewsIds.length === 0 && clock.hour <= FIRST_SEND_LAST_HOUR
    // Comptes qui peuvent encore recevoir un envoi cette semaine (et total des comptes).
    const accountsFree = async () => {
      const counts = await weekCountsFor(0)
      const accounts = (await loadRecipients()).filter((r) => r.kind === "account")
      return { free: accounts.filter((r) => (counts.get(r.email) ?? 0) < MAX_WEEKLY_COLLECTIVE).length, total: accounts.length }
    }
    if (regular || due || firstSend) {
      if (Math.max(accountRoom, prospectRoom) <= 0) nothing = { status: "skipped", reason: "plafond-atteint" }
      else if (sentToday > 0) nothing = { status: "skipped", reason: "deja-envoye-aujourdhui" }
      // Un reliquat de prospects ne passe après le nouveau ticket que si un compte attend celui-ci.
      else if (!due && resumable.length && !(await accountsFree()).free) campaign = resumable[0]
      else if (due) {
        // Envoi unique : attend (« en retard ») tant que la majorité des comptes est au plafond de la semaine.
        const { free, total } = await accountsFree()
        if (free * 2 <= total) nothing = { status: "skipped", reason: "rien-de-nouveau" }
        else if (!store.claimScheduled || (await store.claimScheduled(due.id))) {
          try {
            campaign = await store.createCampaign({
              sendDate: clock.dayKey,
              subject: due.subject,
              newsIds: [],
              items: [campaignToItem(due)],
              kind: "campagne",
              adviceId: `S${due.id}`,
            })
          } finally {
            // Non créée (date déjà prise, erreur) : la campagne redevient « planifiée ».
            if (!campaign) await store.releaseScheduled?.(due.id)
          }
          created = Boolean(campaign)
          if (!campaign) nothing = { status: "skipped", reason: "campagne-du-jour-terminee" }
        }
      } else {
        const fresh = pickFreshNews(sentNewsIds, deps.news)
        // Le mardi, le ticket part même sans nouveauté (conseil seul) ; stock de conseils vide ou non relu : pas de conseil
        // (alerte dans Super-admin › Nouveautés). Hors mardi (premier envoi), les nouveautés sont obligatoires.
        const advice = regular ? pickAdvice((await store.listSentAdviceIds?.()) ?? [], deps.advice ?? ADVICE_PACK) : null
        if (!fresh.shown.length && !advice) nothing = { status: "skipped", reason: "rien-de-nouveau" }
        else {
          const items: NewsletterItem[] = fresh.shown.map((n) => ({
            title: n.title,
            body: n.body,
            section: n.section,
            kind: n.kind,
            where: n.where,
            href: n.href,
            cta: n.cta,
          }))
          const offers = (await store.listPartnerOffers?.(clock.dayKey)) ?? []
          // L187 : actu et bloc blog s'ajoutent au ticket régulier (jamais à eux seuls) ; une lecture en échec = pas de bloc.
          const weekly = regular ? await optionalRead(() => store.getReadyWeeklyNews?.(isoWeekKey(clock.dayKey))) : null
          const recentPost = regular ? await optionalRead(() => store.getRecentBlogPost?.(now)) : null
          // Contenu figé à la création : les passages suivants ne relisent ni le pack ni la boutique.
          campaign = await store.createCampaign({
            sendDate: clock.dayKey,
            subject: newsletterSubject(items),
            newsIds: fresh.all.map((n) => n.id),
            items: [
              ...(advice ? [adviceToItem(advice)] : []),
              ...(weekly ? [weeklyNewsToItem(weekly)] : []),
              ...(recentPost ? [blogToItem(recentPost)] : []),
              ...offers.slice(0, MAX_PARTNER_OFFERS).map(offerToItem),
              ...items,
            ],
            ...(advice ? { adviceId: advice.id } : {}),
          })
          created = Boolean(campaign)
          if (campaign && weekly) await optionalRead(() => store.markWeeklyNewsSent?.(weekly.id))
          if (!campaign) nothing = { status: "skipped", reason: "campagne-du-jour-terminee" }
        }
      }
    }
    campaign ??= (ticketDue ? await withAccountWork() : null) ?? resumable[0] ?? null
    if (!campaign) return nothing
  }

  // Contenu introuvable : aucun e-mail vide.
  if (!campaign.items.length) {
    await store.completeCampaign(campaign.id)
    return { status: "skipped", reason: "rien-de-nouveau" }
  }
  const parts = ticketParts(newsRows(campaign.items))
  if (Math.max(accountRoom, prospectRoom) <= 0 && parts.length < 2) return { status: "skipped", reason: "plafond-atteint" }
  if (created) await sendCopies(campaign, sender, deps.copyTo ?? [], now)
  const collective = campaign.kind === "campagne"

  // 3. Destinataires recalculés à chaque passage (une désinscription compte tout de suite).
  // Les prospects exigent NEWSLETTER_FROM ; sans elle, seuls les comptes sont servis.
  // Campagne : comptes uniquement.
  const recipients = await loadRecipients()
  const eligible = recipients.filter((r) => (r.kind === "account" || (!collective && Boolean(config.from))))
  const done = await store.listCampaignEmails(campaign.id)
  // L169 : plafond de 2 e-mails collectifs par semaine et par adresse ; l'adresse sautée n'est pas rattrapée.
  const weekCounts = await weekCountsFor(campaign.id)
  const prospectsOnly = await outdated(campaign)
  const pending = eligible.filter(
    (r) => !done.has(r.email) && !(prospectsOnly && r.kind === "account") && (weekCounts.get(r.email) ?? 0) < MAX_WEEKLY_COLLECTIVE,
  )

  // Bloc Flow : droit de la formule contrôlé côté serveur, entreprise par entreprise (refus par défaut).
  const companyOf = new Map<string, number>()
  for (const a of (audience as Audience | null)?.accounts ?? []) {
    const email = normalizeEmail(a.email)
    if (a.companyId && !companyOf.has(email)) companyOf.set(email, a.companyId)
  }
  const feature = campaign.items.find((i) => i.block === "advice")?.feature
  const flowAllowed = async (email: string) =>
    !feature || Boolean(await store.canUseFeature?.(companyOf.get(email) ?? 0, feature))

  const pendingAccounts = pending.filter((r) => r.kind === "account")
  // Comptes d'abord (plafond 500, un passage = au plus RUN_MAX_SENDS) ; prospects ensuite, par paliers étalés sur la journée.
  const batch = pendingAccounts.length
    ? pendingAccounts.slice(0, Math.max(0, Math.min(accountRoom, RUN_MAX_SENDS)))
    : pending.slice(0, runBudget(prospectRoom, clock.hour))

  const formationLines = await loadFormationLines(deps.formationSteps, batch.map((r) => r.email))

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
      flow: r.kind === "account" && (await flowAllowed(r.email)),
      formationStep: formationLines.get(r.email),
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
    // Le 2/2 est un envoi de plus : sauté si le 1/2 a déjà atteint le plafond de la semaine.
    const queue = (await store.listPart2Pending(campaign.id)).filter(
      (row) => inAudience.has(row.email) && (weekCounts.get(row.email) ?? 0) + 1 < MAX_WEEKLY_COLLECTIVE,
    )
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
        flow: false,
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

const newsRows = (items: readonly NewsletterItem[]) => items.filter((i) => !i.block)

/** L187 : lecture facultative (actu, blog) : en cas d'erreur (migration en retard), le ticket part sans le bloc. */
async function optionalRead<T>(read: () => Promise<T> | undefined): Promise<T | null> {
  try {
    return (await read()) ?? null
  } catch (error) {
    console.error("[newsletter] contenu de la plateforme illisible", { code: (error as { code?: string })?.code ?? "unknown" })
    return null
  }
}

const offerToItem = (o: { partnerName: string; name: string; promoCode: string; url: string }): NewsletterItem => ({
  block: "partner",
  title: o.name,
  body: o.partnerName,
  code: o.promoCode,
  href: o.url,
})

/** Rendu du ticket `index` (1-based) selon le type de campagne : nouveautés + conseil (mardi) ou campagne. */
function renderCampaignMessage(
  campaign: CampaignRow,
  parts: NewsletterItem[][],
  index: number,
  who: { flow: boolean; formationStep?: FormationStepLine | null; kind: "account" | "prospect"; source: string | null; unsubscribeUrl: string; companyName: string | null; now: Date },
) {
  if (campaign.kind === "campagne") {
    return renderTicket({
      type: "campagne",
      item: campaign.items[0],
      subject: campaign.subject,
      unsubscribeUrl: who.unsubscribeUrl,
      reportNumber: campaign.id,
      date: who.now,
      companyName: who.companyName,
    })
  }
  const advice = campaign.items.find((i) => i.block === "advice")
  return renderNewsletter({
    items: parts[index - 1],
    formationStep: who.formationStep,
    kind: who.kind,
    source: who.source,
    unsubscribeUrl: who.unsubscribeUrl,
    reportNumber: campaign.id,
    date: who.now,
    companyName: who.companyName,
    part: { index, total: parts.length },
    advice: advice && !who.flow ? { ...advice, flowTitle: undefined, flowBody: undefined } : advice,
    offers: campaign.items.filter((i) => i.block === "partner"),
    weeklyNews: campaign.items.find((i) => i.block === "news") ?? null,
    blogPost: campaign.items.find((i) => i.block === "blog") ?? null,
  })
}

/** Une copie par ticket (1/2 et 2/2) pour chaque adresse de SUPER_ADMIN_EMAILS. */
async function sendCopies(campaign: CampaignRow, sender: NewsletterSender, copyTo: string[], now: Date): Promise<void> {
  const parts = ticketParts(newsRows(campaign.items))
  for (const raw of copyTo) {
    const email = normalizeEmail(raw)
    const unsubscribeUrl = unsubscribeUrlFor(email)
    if (!email || !unsubscribeUrl) continue
    for (const [i] of parts.entries()) {
      const message = renderCampaignMessage(campaign, parts, i + 1, {
        flow: true,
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
      formationSteps: async (emails) => (await import("@/lib/formation/store")).nextStepsForTicket(emails),
    })
  } catch (error) {
    console.error("[newsletter] passage en échec", { code: (error as { code?: string })?.code ?? "unknown" })
    return { status: "error" }
  }
}
