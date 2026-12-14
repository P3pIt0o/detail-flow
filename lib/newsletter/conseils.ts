/**
 * L169 — « Le conseil de la semaine » (section « 01 ASTUCE TERRAIN » du ticket du mardi) et e-mails de Campagne (date choisie).
 * Le pack est relu par Clément : une entrée n'est envoyée que si `valide` est true.
 */

import pack from "./packs/conseils-semaine.json"
import type { NewsletterItem } from "./template"

export type AdviceEntry = {
  id: string
  categorie: "technique" | "business" | "organisation"
  theme: string
  titre: string
  texte: string
  /** « Flow s'occupe de ça » : seulement pour une action réellement automatique ; sinon tout le bloc est absent. */
  flowTitre?: string
  flowTexte?: string
  where?: string
  href?: string
  cta?: string
  /** Droit de la formule exigé pour montrer le bloc Flow. */
  feature?: "flow" | "expense_management"
  /** Ligne « Temps passé de votre côté : 0 min » : seulement s'il ne reste vraiment rien à faire au destinataire. */
  zeroMin?: boolean
  valide: boolean
}

export const ADVICE_PACK = pack as readonly AdviceEntry[]

/**
 * Prochain conseil : relu (`valide`), jamais envoyé, et de catégorie (technique / business / organisation) différente du dernier envoyé.
 * `sentIds` : identifiants déjà envoyés, du plus ancien au plus récent. L'ordre du pack fait foi.
 */
export function pickAdvice(sentIds: readonly string[], entries: readonly AdviceEntry[] = ADVICE_PACK): AdviceEntry | null {
  const sent = new Set(sentIds)
  const last = entries.find((e) => e.id === sentIds[sentIds.length - 1])?.categorie
  return entries.find((e) => e.valide && !sent.has(e.id) && e.categorie !== last) ?? null
}

/** Conseils encore envoyables (alerte « stock » du super-admin quand 0). */
export function adviceStock(sentIds: readonly string[], entries: readonly AdviceEntry[] = ADVICE_PACK): number {
  const sent = new Set(sentIds)
  return entries.filter((e) => e.valide && !sent.has(e.id)).length
}

export function adviceToItem(a: AdviceEntry): NewsletterItem {
  return {
    title: a.titre,
    body: a.texte,
    section: a.categorie,
    flowTitle: a.flowTitre,
    flowBody: a.flowTexte,
    where: a.where,
    href: a.href,
    cta: a.cta,
    feature: a.feature,
    zeroMin: a.zeroMin,
    block: "advice",
  }
}

export type CampaignInput = { subject: string; body: string; ctaLabel: string; ctaHref: string; sendOn: string }

export const CAMPAIGN_LIMITS = { subject: 150, body: 2000, ctaLabel: 60, ctaHref: 500 } as const

/** Jour réservé : le mardi au ticket de la semaine (une seule campagne par date en base). */
function weekdayOf(isoDay: string): number {
  return new Date(`${isoDay}T12:00:00Z`).getUTCDay()
}

export function validateCampaignInput(
  raw: { subject?: unknown; body?: unknown; ctaLabel?: unknown; ctaHref?: unknown; sendOn?: unknown },
  today: string,
): { ok: true; value: CampaignInput } | { ok: false; error: string } {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
  const subject = text(raw.subject).replace(/[\r\n]+/g, " ")
  const body = text(raw.body)
  const ctaLabel = text(raw.ctaLabel).replace(/[\r\n]+/g, " ")
  const ctaHref = text(raw.ctaHref)
  const sendOn = text(raw.sendOn)
  if (!subject || subject.length > CAMPAIGN_LIMITS.subject) return { ok: false, error: "Objet obligatoire (150 caractères maximum)." }
  if (!body || body.length > CAMPAIGN_LIMITS.body) return { ok: false, error: "Texte obligatoire (2000 caractères maximum)." }
  if (!ctaLabel || ctaLabel.length > CAMPAIGN_LIMITS.ctaLabel) return { ok: false, error: "Libellé du bouton obligatoire (60 caractères maximum)." }
  // Bouton : chemin interne « /… » ou lien https. Jamais « // », javascript:, ni espace.
  const internal = /^\/(?!\/)[^\s\\]*$/.test(ctaHref)
  let https = false
  if (!internal) {
    try {
      https = new URL(ctaHref).protocol === "https:" && !/\s/.test(ctaHref)
    } catch {
      https = false
    }
  }
  if (ctaHref.length > CAMPAIGN_LIMITS.ctaHref || !(internal || https)) {
    return { ok: false, error: "Lien du bouton : un chemin commençant par « / » ou une adresse https." }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sendOn) || Number.isNaN(Date.parse(`${sendOn}T12:00:00Z`))) {
    return { ok: false, error: "Date d'envoi invalide." }
  }
  if (sendOn <= today) return { ok: false, error: "La date d'envoi doit être dans le futur." }
  const wd = weekdayOf(sendOn)
  if (wd === 2) return { ok: false, error: "Le mardi est réservé au ticket de la semaine (conseil et nouveautés) : choisissez un autre jour." }
  return { ok: true, value: { subject, body, ctaLabel, ctaHref, sendOn } }
}

export function campaignToItem(c: Pick<CampaignInput, "subject" | "body" | "ctaLabel" | "ctaHref">): NewsletterItem {
  return { title: c.subject, body: c.body, href: c.ctaHref, cta: c.ctaLabel }
}
