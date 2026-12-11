/**
 * L112 — E-mail « votre abonnement s'enrichit, au même prix » aux abonnés payants actuels.
 *
 * Fichier PUR (aucun accès base, aucun envoi) : modèle du message, sélection des destinataires et boucle d'envoi
 * avec un expéditeur injecté. Le script manuel `scripts/send-offer-change-email.ts` fournit les lignes et l'envoi.
 * Rien n'est envoyé automatiquement : simulation par défaut, envoi réel seulement avec `--send` (lancé par Clément).
 */

import { ALL_IN_OFFER_NAME } from "@/lib/pricing/plans"
import { SINGLE_OFFER_SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"

/** Statuts d'un abonnement en cours (essai compris) : seuls ces abonnés sont prévenus. */
const CURRENT_SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due"] as const
const PAID_LICENSE_PLANS = ["PRO", "BUSINESS", "ENTERPRISE"] as const

export type OfferChangeCandidate = {
  companyId: number
  companyName: string
  ownerEmail: string | null
  billingMode: string
  licensePlan: string | null
  stripeSubscriptionId: string | null
  subscriptionStatus: string | null
  /** Le Price actuel est-il un Price de l'offre unique ? (nouvel abonné : rien à annoncer) */
  onAllInPrice: boolean
}

export type OfferChangeRecipient = { companyId: number; to: string }

/** Abonnés PAYANTS actuels à un ancien prix (abonnement Stripe en cours). Gratuit, Lifetime et Fondateur exclus. */
export function selectOfferChangeRecipients(rows: readonly OfferChangeCandidate[]): OfferChangeRecipient[] {
  const seen = new Set<number>()
  const result: OfferChangeRecipient[] = []
  for (const row of rows) {
    if (seen.has(row.companyId)) continue
    const email = row.ownerEmail?.trim() ?? ""
    const eligible =
      row.billingMode === "subscription" &&
      Boolean(row.stripeSubscriptionId) &&
      (PAID_LICENSE_PLANS as readonly string[]).includes(row.licensePlan ?? "") &&
      (CURRENT_SUBSCRIPTION_STATUSES as readonly string[]).includes(row.subscriptionStatus ?? "") &&
      !row.onAllInPrice &&
      /^\S+@\S+\.\S+$/.test(email)
    if (!eligible) continue
    seen.add(row.companyId)
    result.push({ companyId: row.companyId, to: email })
  }
  return result
}

const SMS_INCLUDED = SINGLE_OFFER_SMS_MONTHLY_INCLUDED_BY_PLAN.ENTERPRISE

export const OFFER_CHANGE_EMAIL = {
  subject: `Votre abonnement ${ALL_IN_OFFER_NAME} s'enrichit, au même prix`,
  paragraphs: [
    "Bonjour,",
    `${ALL_IN_OFFER_NAME} n'a désormais plus qu'une seule offre payante, avec tout dedans.`,
    `Pour vous : votre prix ne change pas, et vous profitez automatiquement de toute l'offre, dont ${SMS_INCLUDED} SMS offerts chaque mois, les prospects et les abonnements clients sans limite.`,
    "Vous n'avez rien à faire.",
    "L'équipe DetailFlow",
  ],
} as const

/** Corps HTML simple (aucun lien, aucune donnée du tenant). */
export function buildOfferChangeEmailHtml(): string {
  const [hello, intro, forYou, nothing, signature] = OFFER_CHANGE_EMAIL.paragraphs
  const strong = forYou.replace("votre prix ne change pas", "<strong>votre prix ne change pas</strong>")
  return [
    `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2430">`,
    `<p>${hello}</p>`,
    `<p>${intro}</p>`,
    `<p>${strong}</p>`,
    `<p>${nothing}</p>`,
    `<p>${signature}</p>`,
    `</div>`,
  ].join("")
}

export type OfferChangeSend = (args: { to: string; subject: string; html: string }) => Promise<{ ok: boolean; error?: string }>

export type OfferChangeReport = { mode: "simulation" | "envoi"; targeted: number; sent: number; failed: number[] }

/** Simulation par défaut : n'appelle `send` que si `dryRun` est explicitement faux. */
export async function runOfferChangeEmail(input: {
  rows: readonly OfferChangeCandidate[]
  dryRun: boolean
  send: OfferChangeSend
}): Promise<OfferChangeReport> {
  const recipients = selectOfferChangeRecipients(input.rows)
  const report: OfferChangeReport = {
    mode: input.dryRun ? "simulation" : "envoi",
    targeted: recipients.length,
    sent: 0,
    failed: [],
  }
  if (input.dryRun) return report
  const html = buildOfferChangeEmailHtml()
  for (const r of recipients) {
    const result = await input.send({ to: r.to, subject: OFFER_CHANGE_EMAIL.subject, html })
    if (result.ok) report.sent += 1
    else report.failed.push(r.companyId)
  }
  return report
}
