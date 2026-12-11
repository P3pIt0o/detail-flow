/**
 * L90 — Orchestration des campagnes (création + passe d'envoi), SANS accès direct
 * à la base : tout passe par des « ports » (lib/campaigns/store.ts en production,
 * des faux en mémoire dans les tests). Le companyId est TOUJOURS fourni par
 * l'appelant serveur (requireCompanyMember) ou lu en base par la passe cron.
 */

import { tenantLocalToInstant } from "@/lib/notifications/schedule"
import {
  CAMPAIGNS_DISABLED_MESSAGE,
  CAMPAIGNS_LOCKED_MESSAGE,
  CAMPAIGNS_MIGRATION_MESSAGE,
  buildAudience,
  buildCampaignEmailHtml,
  buildSmsText,
  classifyEmailFailure,
  classifySmsFailure,
  firstNameOf,
  hourlyAllowance,
  insufficientCreditsMessage,
  localDate,
  personalize,
  smsSegmentCount,
  smsWindowOpen,
  validateDraft,
  type AudienceRecipient,
  type CampaignChannel,
  type CampaignSegment,
  type DraftInput,
  type HistoryRow,
  type UnsubscribedSets,
  type ValidDraft,
} from "./core"
import { campaignLinkUrl } from "./tokens"

export type CampaignFeature = "client_campaigns" | "sms"
export type CompanyInfo = { name: string; timezone: string; slug: string; email?: string | null; status?: string | null }
export type LinkContext = { base: string; secret: string }

export type PreparedRecipient = AudienceRecipient & { ref: string; smsText: string | null; creditsHeld: number }

export type PersistArgs = {
  companyId: number
  createdByUserId: string | null
  draft: ValidDraft
  serviceName: string | null
  recipients: PreparedRecipient[]
  creditsNeeded: number
}

export type CreatePorts = {
  enabled(): boolean
  canUse(companyId: number, key: CampaignFeature): Promise<boolean>
  schemaReady(): Promise<boolean>
  company(companyId: number): Promise<CompanyInfo | null>
  /** Nom de la prestation SI elle appartient au tenant, sinon null. */
  serviceName(companyId: number, serviceId: number): Promise<string | null>
  history(companyId: number): Promise<HistoryRow[]>
  unsubscribed(companyId: number): Promise<UnsubscribedSets>
  balance(companyId: number): Promise<number>
  linkContext(): LinkContext | null
  newRef(): string
  /** Insère campagne + destinataires ET réserve les crédits en UNE transaction (solde ≥ besoin). */
  persist(args: PersistArgs): Promise<PersistResult>
}

export type PersistResult =
  | { ok: true; campaignId: number }
  | { ok: false; reason: "insufficient_credits"; balance: number }
  /** Campagne identique enregistrée il y a quelques minutes : rien n'est écrit ni débité. */
  | { ok: false; reason: "duplicate" }

export const DUPLICATE_CAMPAIGN_ERROR = "Cette campagne vient déjà d'être enregistrée. Consultez l'historique."

type Fail = { ok: false; error: string; missingCredits?: number }

async function prepare(
  companyId: number,
  input: DraftInput,
  ports: CreatePorts,
  now: Date,
): Promise<
  | Fail
  | { ok: true; draft: ValidDraft; serviceName: string | null; recipients: PreparedRecipient[]; excludedUnsubscribed: number; creditsNeeded: number }
> {
  if (!ports.enabled()) return { ok: false, error: CAMPAIGNS_DISABLED_MESSAGE }
  if (!(await ports.canUse(companyId, "client_campaigns"))) return { ok: false, error: CAMPAIGNS_LOCKED_MESSAGE }
  if (!(await ports.schemaReady())) return { ok: false, error: CAMPAIGNS_MIGRATION_MESSAGE }
  const company = await ports.company(companyId)
  if (!company) return { ok: false, error: CAMPAIGNS_MIGRATION_MESSAGE }

  const v = validateDraft(input, now, (d, t) => tenantLocalToInstant(d, t, company.timezone || "Europe/Paris"))
  if (!v.ok) return v
  const draft = v.draft
  if (draft.channel === "sms" && !(await ports.canUse(companyId, "sms")))
    return { ok: false, error: "Les SMS ne sont pas inclus dans votre offre." }

  let serviceName: string | null = null
  if (draft.segment === "service") {
    serviceName = draft.serviceId != null ? await ports.serviceName(companyId, draft.serviceId) : null
    if (!serviceName) return { ok: false, error: "Prestation introuvable." }
  }

  const links = ports.linkContext()
  if (!links) return { ok: false, error: "Le lien de désinscription est indisponible : envoi impossible pour le moment." }

  const [rows, unsubscribed] = await Promise.all([ports.history(companyId), ports.unsubscribed(companyId)])
  const audience = buildAudience({
    rows,
    segment: draft.segment,
    serviceId: draft.serviceId,
    channel: draft.channel,
    today: localDate(now, company.timezone),
    unsubscribed,
  })

  const recipients: PreparedRecipient[] = audience.recipients.map((r) => {
    const ref = ports.newRef()
    if (draft.channel !== "sms") return { ...r, ref, smsText: null, creditsHeld: 0 }
    const smsText = buildSmsText(draft.body, {
      firstName: firstNameOf(r.name),
      companyName: company.name,
      bookingUrl: campaignLinkUrl(links.base, "c", companyId, ref, links.secret),
      unsubscribeUrl: campaignLinkUrl(links.base, "u", companyId, ref, links.secret),
    })
    return { ...r, ref, smsText, creditsHeld: smsSegmentCount(smsText) }
  })
  const creditsNeeded = recipients.reduce((s, r) => s + r.creditsHeld, 0)
  return { ok: true, draft, serviceName, recipients, excludedUnsubscribed: audience.excludedUnsubscribed, creditsNeeded }
}

export type PreviewResult =
  | Fail
  | {
      ok: true
      recipients: number
      excludedUnsubscribed: number
      creditsNeeded: number
      balance: number | null
      channel: CampaignChannel
      example: string | null
    }

/** Résumé avant validation (aucune écriture). */
export async function previewCampaign(companyId: number, input: DraftInput, ports: CreatePorts, now: Date): Promise<PreviewResult> {
  // Le résumé n'écrit rien : la confirmation du consentement SMS n'est exigée qu'à la validation.
  const p = await prepare(companyId, { ...input, smsConsent: true }, ports, now)
  if (!p.ok) return p
  const balance = p.draft.channel === "sms" ? await ports.balance(companyId) : null
  return {
    ok: true,
    recipients: p.recipients.length,
    excludedUnsubscribed: p.excludedUnsubscribed,
    creditsNeeded: p.creditsNeeded,
    balance,
    channel: p.draft.channel,
    example: p.recipients[0]?.smsText ?? null,
  }
}

export type CreateResult = Fail | { ok: true; campaignId: number; recipients: number; scheduled: boolean }

/** Validation finale : destinataires figés, crédits réservés en une seule opération. */
export async function createCampaign(
  companyId: number,
  userId: string | null,
  input: DraftInput,
  ports: CreatePorts,
  now: Date,
): Promise<CreateResult> {
  const p = await prepare(companyId, input, ports, now)
  if (!p.ok) return p
  if (p.recipients.length === 0) return { ok: false, error: "Aucun client ne correspond à ce choix." }
  const res = await ports.persist({
    companyId,
    createdByUserId: userId,
    draft: p.draft,
    serviceName: p.serviceName,
    recipients: p.recipients,
    creditsNeeded: p.creditsNeeded,
  })
  if (!res.ok) {
    if (res.reason === "duplicate") return { ok: false, error: DUPLICATE_CAMPAIGN_ERROR }
    return {
      ok: false,
      error: insufficientCreditsMessage(p.creditsNeeded, res.balance),
      missingCredits: p.creditsNeeded - res.balance,
    }
  }
  return { ok: true, campaignId: res.campaignId, recipients: p.recipients.length, scheduled: p.draft.scheduledAt.getTime() > now.getTime() }
}

/* --------------------------------- Passe --------------------------------- */

export type DueCampaign = {
  id: number
  companyId: number
  channel: CampaignChannel
  subject: string | null
  body: string
  segment?: CampaignSegment
}
export type ClaimedRecipient = {
  id: number
  ref: string
  email: string | null
  phone: string | null
  name: string
  smsText: string | null
  creditsHeld: number
}
export type FinishOutcome = "sent" | "failed" | "uncertain" | "unsubscribed" | "retry" | "cancelled"
type SendResult = { ok: boolean; id?: string; error?: string }

export type PassPorts = {
  enabled(): boolean
  schemaReady(): Promise<boolean>
  /** Envois restés « en cours » trop longtemps → « à vérifier » (jamais renvoyés, crédit gardé). */
  markStale(now: Date): Promise<number>
  /** Campagnes programmées échues → « en cours ». */
  activateDue(now: Date): Promise<number>
  sendingCampaigns(): Promise<DueCampaign[]>
  canUse(companyId: number, key: CampaignFeature): Promise<boolean>
  company(companyId: number): Promise<CompanyInfo | null>
  /** Réservations du tenant, pour revérifier une relance d'inactivité au moment de l'envoi. */
  history?(companyId: number): Promise<HistoryRow[]>
  /** Annule la campagne et rend les crédits des destinataires encore en attente. */
  cancelCampaign(companyId: number, campaignId: number, now: Date): Promise<void>
  /**
   * Réclame atomiquement (pending → sending) au plus `allowance(envoisDeLaDernièreHeure)`
   * destinataires, sous verrou par entreprise (deux passes ne dépassent pas la limite).
   */
  claim(companyId: number, campaignId: number, now: Date, allowance: (sentLastHour: number) => number): Promise<ClaimedRecipient[]>
  isUnsubscribed(companyId: number, email: string | null, phone: string | null): Promise<boolean>
  linkContext(): LinkContext | null
  sendEmail(args: { to: string; subject: string; html: string; fromName: string; replyTo?: string }): Promise<SendResult>
  sendSms(args: { to: string; message: string; companyId: number }): Promise<SendResult>
  /** Fige le résultat d'un destinataire « en cours » ; échec / désinscription rendent son crédit (une fois). */
  finish(companyId: number, recipientId: number, outcome: FinishOutcome, now: Date, errorCode?: string | null): Promise<void>
  completeIfDrained(companyId: number, campaignId: number, now: Date): Promise<void>
}

export type CampaignPassResult = {
  ran: boolean
  reason?: string
  campaigns: number
  sent: number
  failed: number
  uncertain: number
  unsubscribed: number
  deferred: number
  stale: number
}

const EMPTY_PASS: Omit<CampaignPassResult, "ran"> = {
  campaigns: 0,
  sent: 0,
  failed: 0,
  uncertain: 0,
  unsubscribed: 0,
  deferred: 0,
  stale: 0,
}

async function deliver(
  c: DueCampaign,
  company: CompanyInfo,
  r: ClaimedRecipient,
  links: LinkContext | null,
  ports: PassPorts,
): Promise<{ outcome: FinishOutcome; code: string | null }> {
  try {
    if (c.channel === "email") {
      if (!r.email || !links) return { outcome: "failed", code: "no_email" }
      const html = buildCampaignEmailHtml({
        companyName: company.name,
        body: c.body,
        firstName: firstNameOf(r.name),
        clickUrl: campaignLinkUrl(links.base, "c", c.companyId, r.ref, links.secret),
        unsubscribeUrl: campaignLinkUrl(links.base, "u", c.companyId, r.ref, links.secret),
      })
      const res = await ports.sendEmail({
        to: r.email,
        subject: personalize(c.subject ?? "", firstNameOf(r.name)).replace(/^[\s,;:]+/, "") || company.name,
        html,
        fromName: company.name,
        ...(company.email ? { replyTo: company.email } : {}),
      })
      if (res.ok) return { outcome: "sent", code: null }
      return { outcome: classifyEmailFailure(res.error), code: "email_failed" }
    }
    if (!r.phone || !r.smsText) return { outcome: "failed", code: "no_phone" }
    const res = await ports.sendSms({ to: r.phone, message: r.smsText, companyId: c.companyId })
    if (res.ok) return { outcome: "sent", code: null }
    const kind = classifySmsFailure(res.error)
    return { outcome: kind, code: kind === "uncertain" ? "sms_uncertain" : "sms_failed" }
  } catch {
    // Exception pendant l'appel fournisseur : le message a pu partir. Jamais renvoyé.
    return { outcome: "uncertain", code: "exception" }
  }
}

/**
 * Relance d'inactivité : contacts qui correspondent ENCORE au segment aujourd'hui
 * (les destinataires sont figés à la validation ; entre-temps un client a pu revenir
 * ou reprendre RDV). null = segment sans condition d'inactivité.
 */
async function stillInactive(c: DueCampaign, company: CompanyInfo, ports: PassPorts, now: Date): Promise<Set<string> | null> {
  if (!c.segment?.startsWith("inactive_") || !ports.history) return null
  const audience = buildAudience({
    rows: await ports.history(c.companyId),
    segment: c.segment,
    channel: c.channel,
    today: localDate(now, company.timezone),
    // Les désinscriptions sont contrôlées à part, destinataire par destinataire.
    unsubscribed: { emails: new Set(), phones: new Set() },
  })
  return new Set(audience.recipients.map((r) => r.contactKey))
}

/** Marge minimale pour traiter un destinataire de plus (appel fournisseur + écriture). */
const MIN_TIME_PER_RECIPIENT_MS = 5_000

/**
 * Destinataires réservés à la fois : si la fonction est coupée, seuls ceux-là passent
 * « à vérifier » ; les suivants restent « en attente » avec leur crédit.
 */
export const CAMPAIGN_CLAIM_SIZE = 10

export type PassOptions = {
  /** Temps restant avant la fin de la fonction ; absent = pas de budget (tests, appels manuels). */
  timeLeftMs?: () => number
  /** Pause après chaque e-mail (cadence Resend) ; absente = aucune. */
  pause?: () => Promise<void>
}

/** Passe cron (toutes les 30 min, dans /api/cron/notifications). */
export async function runCampaignPass(now: Date, ports: PassPorts, opts: PassOptions = {}): Promise<CampaignPassResult> {
  const hasTime = () => !opts.timeLeftMs || opts.timeLeftMs() > MIN_TIME_PER_RECIPIENT_MS
  if (!ports.enabled()) return { ran: false, reason: "disabled", ...EMPTY_PASS }
  if (!(await ports.schemaReady())) return { ran: false, reason: "migration_pending", ...EMPTY_PASS }

  const acc: CampaignPassResult = { ran: true, ...EMPTY_PASS }
  acc.stale = await ports.markStale(now)
  await ports.activateDue(now)
  const due = await ports.sendingCampaigns()
  acc.campaigns = due.length
  const links = ports.linkContext()

  // Un paquet par entreprise à tour de rôle : le quota commun d'e-mails est partagé.
  const prepared = new Map<number, { company: CompanyInfo; eligible: Set<string> | null }>()
  let queue = due
  let served = new Set<number>()
  let waiting: DueCampaign[] = []
  while (queue.length > 0 && hasTime()) {
    const [c, ...rest] = queue
    queue = rest
    if (served.has(c.companyId)) waiting.push(c)
    else {
      const more = await serveOneBatch(c)
      if (more !== null) served.add(c.companyId)
      if (more) waiting.push(c)
    }
    if (queue.length === 0) {
      queue = waiting
      waiting = []
      served = new Set()
    }
  }
  return acc

  async function prepare(c: DueCampaign) {
      const known = prepared.get(c.id)
      if (known) return known
      const allowed =
        (await ports.canUse(c.companyId, "client_campaigns")) && (c.channel !== "sms" || (await ports.canUse(c.companyId, "sms")))
      const company = allowed ? await ports.company(c.companyId) : null
      // Droit perdu, compte suspendu ou archivé : campagne annulée, crédits rendus.
      if (!allowed || company?.status === "SUSPENDED" || company?.status === "ARCHIVED") {
        await ports.cancelCampaign(c.companyId, c.id, now)
        return null
      }
      if (!company) return null
      if (c.channel === "sms" && !smsWindowOpen(now, company.timezone)) return null
      if (c.channel === "email" && !links) return null
      const ready = { company, eligible: await stillInactive(c, company, ports, now) }
      prepared.set(c.id, ready)
      return ready
  }

  /** null = rien réservé ; true = paquet plein, d'autres destinataires peuvent suivre. */
  async function serveOneBatch(c: DueCampaign): Promise<boolean | null> {
    try {
      const ready = await prepare(c)
      if (!ready) return null
      const { company, eligible } = ready
      // Après un report (budget, panne, cadence), plus de réservation : on ne reprend pas
      // les mêmes lignes en boucle, la passe suivante s'en charge.
      let stopped = false
      let refused = false
        const batch = await ports.claim(c.companyId, c.id, now, (sent) => Math.min(CAMPAIGN_CLAIM_SIZE, hourlyAllowance(sent)))
        for (const r of batch) {
          if (refused || !hasTime()) {
            // Rien n'est parti pour ce destinataire, il repasse « en attente »
            // (jamais « à vérifier » : son crédit n'est pas perdu).
            stopped = true
            acc.deferred += 1
            await ports.finish(c.companyId, r.id, "retry", now)
            continue
          }
          let unsub: boolean
          try {
            unsub = await ports.isUnsubscribed(c.companyId, r.email, r.phone)
          } catch {
            stopped = true
            acc.deferred += 1
            await ports.finish(c.companyId, r.id, "retry", now)
            continue
          }
          if (unsub) {
            acc.unsubscribed += 1
            await ports.finish(c.companyId, r.id, "unsubscribed", now)
            continue
          }
          if (eligible && !eligible.has((c.channel === "email" ? r.email : r.phone) ?? "")) {
            // Client revenu : rien ne part, son crédit éventuel est rendu.
            await ports.finish(c.companyId, r.id, "cancelled", now, "no_longer_inactive")
            continue
          }
          const { outcome, code } = await deliver(c, company, r, links, ports)
          if (outcome === "sent") acc.sent += 1
          else if (outcome === "uncertain") acc.uncertain += 1
          else if (outcome === "retry") {
            refused = true
            stopped = true
            acc.deferred += 1
          } else acc.failed += 1
          await ports.finish(c.companyId, r.id, outcome, now, code)
          if (c.channel === "email") await opts.pause?.()
        }
      await ports.completeIfDrained(c.companyId, c.id, now)
      if (batch.length === 0) return null
      return !stopped && batch.length >= CAMPAIGN_CLAIM_SIZE
    } catch {
      console.error("[campaigns] campaign_pass_error", { campaignId: c.id, companyId: c.companyId })
      return null
    }
  }
}
