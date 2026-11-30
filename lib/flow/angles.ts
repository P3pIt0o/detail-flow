/**
 * L126 — Angles de prospection (fichier PUR, sans mot du métier).
 *
 * Croise le type d'entreprise (règles du pack) avec le catalogue RÉEL du pro :
 * « Pourquoi lui », « Quoi lui proposer » (nombre de passages × prix réel d'une
 * prestation du catalogue, jamais un prix inventé) et les messages par canal.
 * Si la prestation utile manque, l'angle le signale au lieu d'inventer.
 */

import type { FlowProspectCategory, FlowProspectMessageContext, FlowProspectsTexts } from "./pack"

/** Prestation visible du catalogue : prix le plus bas (centimes) ; `fromPrice` si d'autres prix existent. */
export type CatalogItem = { name: string; priceCents: number; fromPrice: boolean }

/** minuscules, sans accent, espaces réduits. */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Premier mot-clé (ordre de préférence) présent dans un nom ; à égalité, la prestation la moins chère.
 * `exclude` : mots qui écartent une prestation (ex. haut de gamme pour l'offre principale).
 */
export function findService(catalog: CatalogItem[], match: string[], exclude: string[] = []): CatalogItem | null {
  const ex = exclude.map(normalizeName)
  const priced = catalog.filter(
    (c) => Number.isInteger(c.priceCents) && c.priceCents > 0 && !ex.some((w) => normalizeName(c.name).includes(w)),
  )
  for (const word of match) {
    const w = normalizeName(word)
    const hits = priced.filter((c) => normalizeName(c.name).includes(w))
    if (hits.length) return [...hits].sort((a, b) => a.priceCents - b.priceCents)[0]
  }
  return null
}

export function formatEuros(cents: number): string {
  const euros = cents / 100
  return Number.isInteger(euros)
    ? `${euros.toLocaleString("fr-FR")} €`
    : `${euros.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
}

export function priceLabel(item: CatalogItem, cents = item.priceCents): string {
  return item.fromPrice ? `à partir de ${formatEuros(cents)}` : formatEuros(cents)
}

export type ProspectAngle = {
  categoryId: string
  why: string
  offer: string
  pitch: string
  /** Formule chiffrée (null si la prestation utile manque). */
  formula: string | null
  /** Prestation utile absente (null si présente). */
  missing: string | null
  /** Autre idée (valorisation), seulement si le catalogue la permet. */
  bonus: string | null
  service: CatalogItem | null
  /** Plus haut = plus adapté (prestation présente, déplacement possible). */
  score: number
}

export function angleFor(cat: FlowProspectCategory, texts: FlowProspectsTexts, catalog: CatalogItem[], mobile: boolean): ProspectAngle {
  const a = cat.angle
  // Une prestation de valorisation (ex. « … complète » haut de gamme) ne sert jamais de base à l'offre principale.
  const service = findService(catalog, a.match, texts.bonus.match)
  const canGo = !a.needsMobile || mobile
  const formula = service
    ? texts.formula({
        offer: a.offer,
        visits: a.visits,
        service: service.name,
        price: priceLabel(service),
        total: a.visits ? priceLabel(service, a.visits * service.priceCents) : null,
      })
    : null
  const bonusService = cat.bonus ? findService(catalog, texts.bonus.match) : null
  return {
    categoryId: cat.id,
    why: canGo ? a.why : (a.noMobile ?? a.why),
    offer: a.offer,
    pitch: a.pitch,
    formula,
    missing: service ? null : a.missing,
    bonus: bonusService ? texts.bonus.text(bonusService.name, priceLabel(bonusService)) : null,
    service,
    score: (service ? 2 : 0) + (canGo ? 1 : 0),
  }
}

/** Catégories du plus adapté au moins adapté (ordre du pack à égalité). */
export function rankCategories(
  texts: FlowProspectsTexts,
  catalog: CatalogItem[],
  mobile: boolean,
): { category: FlowProspectCategory; angle: ProspectAngle }[] {
  return texts.categories
    .map((category, i) => ({ category, angle: angleFor(category, texts, catalog, mobile), i }))
    .sort((x, y) => y.angle.score - x.angle.score || x.i - y.i)
    .map(({ category, angle }) => ({ category, angle }))
}

export type ProspectMessages = {
  visit: string
  phone: string
  email: { subject: string; body: string; href: string }
  linkedin: { text: string; href: string }
}

export function prospectMessages(texts: FlowProspectsTexts, c: FlowProspectMessageContext): ProspectMessages {
  const m = texts.messages
  const subject = m.emailSubject(c)
  const body = m.emailBody(c)
  return {
    visit: m.visit(c),
    phone: m.phone(c),
    email: { subject, body, href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` },
    linkedin: {
      text: m.linkedin(c),
      href: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(c.prospect)}`,
    },
  }
}

/** Prénom du membre connecté pour le message de visite : premier mot du nom du compte (null si inexploitable). */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? ""
  if (!first || first.length > 40 || first.includes("@")) return null
  return first
}

/** Bandeau après une recherche (aperçu validé : « 14 <pluriel> ajoutés à vos prospects. 3 y étaient déjà. »). */
export function searchBanner(added: number, existing: number, plural: string): string {
  if (added === 0 && existing === 0) return "Aucun résultat dans ce rayon. Essayez plus loin."
  const head = added === 1 ? "1 ajouté à vos prospects." : `${added} ${plural} ajoutés à vos prospects.`
  // « déjà là » inclut un contact existant du CRM (même téléphone), qui n'est pas recréé.
  return existing > 0 ? `${head} ${existing} y ${existing > 1 ? "étaient" : "était"} déjà.` : head
}

/** Prospect tel que lu en base (déjà filtré par companyId). */
export type StoredProspect = {
  id: number
  name: string
  phone: string | null
  status: string
  contactedAt: string | null
  nextFollowUpAt: string | null
  categoryId: string | null
  city: string | null
  distanceKm: number | null
  website: string | null
  due: boolean
}

export type ProspectView = StoredProspect & {
  categoryLabel: string | null
  angle: Pick<ProspectAngle, "why" | "offer" | "formula" | "missing" | "bonus"> | null
  messages: ProspectMessages | null
}

/** Fiche affichée : angle et messages calculés côté serveur avec le catalogue du tenant. */
export function prospectView(
  p: StoredProspect,
  texts: FlowProspectsTexts,
  setup: { business: string; businessCity: string | null; catalog: CatalogItem[]; mobile: boolean; firstName?: string | null },
): ProspectView {
  const cat = texts.categories.find((c) => c.id === p.categoryId) ?? null
  if (!cat) return { ...p, categoryLabel: null, angle: null, messages: null }
  const angle = angleFor(cat, texts, setup.catalog, setup.mobile)
  const messages = prospectMessages(texts, {
    prospect: p.name,
    city: p.city,
    business: setup.business,
    businessCity: setup.businessCity,
    offer: angle.offer,
    pitch: angle.pitch,
    intro: cat.angle.intro,
    service: angle.service?.name ?? null,
    price: angle.service ? priceLabel(angle.service) : null,
    firstName: setup.firstName ?? null,
  })
  const { why, offer, formula, missing, bonus } = angle
  return { ...p, categoryLabel: cat.label, angle: { why, offer, formula, missing, bonus }, messages }
}
