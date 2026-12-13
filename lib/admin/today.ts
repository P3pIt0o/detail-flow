/**
 * L96 — Écran « Aujourd'hui » : composition PURE (aucune base, aucun réseau).
 *
 * Reçoit les données réelles du tenant (lues par `today-query.ts`) et décide ce
 * que l'écran montre : étapes de démarrage, rendez-vous du jour ou prochain, semaine,
 * carte principale, « À traiter » et chiffres. Un bloc sans contenu est absent (jamais vide).
 */

import { getCustomSiteAdminProfile } from "@/lib/admin/custom-site-admin-profile"
import { computeMonthlyFinancials, type PaymentRow } from "@/lib/admin/financials"
import { displayPersonName } from "@/lib/admin/person-name"
import { isWorkshopAddressComplete } from "@/lib/booking/location-shared"
import { buildMapsDirectionsUrl } from "@/lib/notifications/maps"
import type { OnboardingIntentValue } from "@/lib/onboarding/intent"
import type { FlowRaw } from "@/lib/flow/query"

/** Absence (en jours) à partir de laquelle un client est proposé à la relance (seuil de la fiche client). */
export const RELAUNCH_AFTER_DAYS = 60

export type TodayBooking = {
  id: number
  customerName: string
  customerPhone: string | null
  address: string | null
  startTime: string
  status: string
  totalCents: number
  depositCents: number
  /** Paiements en ligne de ce rendez-vous (reçu moins remboursé). */
  paidOnlineCents: number
  /** L74 : part réglée par carte cadeau (utilisations définitives). Absente = 0. */
  giftCents?: number
  isDemo: boolean
  locationType: string | null
  items: { service: string | null; brand: string | null; model: string | null; type: string | null }[]
  /** L105 : position déjà en base (jamais géocodée à l'affichage) ; absente sur une base ancienne. */
  lat?: number | null
  lng?: number | null
}

/** L105 — visite passée encore « confirmée » (30 derniers jours). */
export type ToFinishRow = { id: number; date: string; customerName: string; vehicle: string | null }

export type TodayFigures = {
  monthStart: string
  monthEnd: string
  prevStart: string
  prevEnd: string
  revenueCents: number
  prevRevenueCents: number
  bookings: number
  prevBookings: number
  payments: PaymentRow[]
  visits30: number
  /** Réservations faites en ligne, créées sur les 30 derniers jours. */
  onlineBookings30: number
}

export type TodayData = {
  /** Date du jour dans le fuseau de l'entreprise (AAAA-MM-JJ). */
  today: string
  settings: {
    businessName: string | null
    businessPhone: string | null
    businessAddress: string | null
    billingConfirmed: boolean
    mobileEnabled: boolean
    workshopEnabled: boolean
    workshopAddress: string
    workshopPostalCode: string
    workshopCity: string
    /** Adresse de départ géolocalisée (nécessaire au déplacement). */
    hasBaseLocation: boolean
    /** TVA activée : la facture l'ajoute au total de la réservation. */
    vatEnabled: boolean
    /** L105 : frais de déplacement réglés et point de départ (lecture seule). */
    pricePerKmCents?: number
    freeDistanceKm?: number
    baseLat?: number | null
    baseLng?: number | null
  }
  serviceCount: number
  vehicleTypeCount: number
  openDayCount: number
  publishedPage: boolean
  /** Au moins une vraie réservation (hors démonstration). */
  hasBooking: boolean
  todayBookings: TodayBooking[]
  nextBooking: { id: number; date: string; startTime: string; customerName: string; services: string[] } | null
  /** Nombre de rendez-vous par jour sur 7 jours (jours sans rendez-vous absents). */
  week?: { date: string; count: number }[]
  /** Clients à relancer. */
  lapsed: { count: number } | null
  /** L106 : clients à relancer selon le rythme habituel de leurs véhicules (`lib/admin/rebook.ts`). */
  rebookCount?: number
  pendingDeposit: number
  /** L185 : parmi elles, celles dont la date limite de l'acompte est passée. */
  lateDepositCount?: number
  /** L'une des réservations en attente (sert au lien direct quand il n'y en a qu'une). */
  pendingDepositId?: number | null
  /** `…since` : date (AAAA-MM-JJ) du plus ancien élément en attente ; absente si inconnue. */
  pendingDepositSince?: string | null
  requests: { newCount: number; acceptedCount: number; quoteSentCount: number; firstActionId: number | null; since?: string | null }
  unpaid: { count: number; cents: number; currencies: string[]; firstId: number | null; since?: string | null }
  subscriptionRequests: number
  subscriptionSince?: string | null
  cancellationRequests: number
  cancellationSince?: string | null
  leadsDue: number
  /** null sans le droit `business_stats`. */
  figures: TodayFigures | null
  /** L105 : visites à terminer (5 premières + total). */
  toFinish?: { total: number; items: ToFinishRow[] }
  /** L125 : données de Flow (null sans le droit `flow` ou table absente). */
  flow?: FlowRaw | null
}

export type TodayContext = {
  /** Ajoute le paramètre tenant aux liens internes. */
  href: (path: string) => string
  intent: OnboardingIntentValue | null
  customSiteKey: string | null
  distributionMode: string | null
  /** Texte de présentation du site renseigné (parcours historique). */
  siteTextComplete: boolean
  paymentsEnabled: boolean
  /** Lien public à partager, résolu côté serveur. */
  shareUrl: string
  /** Adresse du site, pour « Voir mon site » (site sur mesure). */
  siteUrl?: string | null
}

export type SetupStep = {
  key: "company" | "service" | "hours" | "page" | "share"
  title: string
  done: boolean
  /** null : l'étape se fait sur place (partage du lien). */
  href: string | null
}

export type Appointment = {
  id: number
  time: string
  name: string
  phone: string | null
  vehicle: string | null
  services: string
  address: string | null
  atWorkshop: boolean
  mapsUrl: string | null
  status: string
  canFinish: boolean
  /** Montant affiché sur le bouton ; null si TVA, acompte ou paiement en ligne rendent le reste incertain ici. */
  amountCents: number | null
  paidOnlineCents: number
  /** Total (sans TVA à ajouter) déjà réglé en ligne : ne rien encaisser. */
  paidInFull: boolean
  /** Avertissements affichés avant de confirmer. */
  paymentNotes: string[]
  href: string
  /** L105 : écran « Fin de visite » ; null si la visite ne peut pas être terminée ici. */
  finishHref: string | null
}

export type ToFinishItem = { id: number; name: string; vehicle: string | null; date: string; href: string }

export type Suggestion = { kind: "share" } | { kind: "site"; href: string }

export type TodoItem = { key: string; label: string; detail: string | null; action: string; href: string }

export type MainCard = { key: string; title: string; detail: string | null; action: string; href: string }

export type WeekDay = { date: string; weekday: string; day: string; count: number; label: string; href: string }

/** `label` : clé courte ; `caption` : libellé affiché sous le grand chiffre (L132). */
export type Figure = { label: string; caption: string; value: string; previous: string; hint: string }

export type TodayModel = {
  dateLabel: string
  setup: { steps: SetupStep[]; doneCount: number } | null
  day: { next: Appointment | null; list: Appointment[] } | null
  /** Prochain rendez-vous, quand il n'en reste aucun aujourd'hui. */
  upcoming: { when: string; detail: string; href: string } | null
  /** Aucun rendez-vous à venir : l'unique action proposée. */
  suggestion: Suggestion | null
  /** null : compte qui démarre sans rendez-vous (la liste d'étapes suffit). */
  week: WeekDay[] | null
  main: MainCard | null
  todo: TodoItem[]
  figures: Figure[] | null
  traffic: string | null
  shareUrl: string
  /** L146 : site sur mesure, pas de bouton de partage. */
  hideShare: boolean
  /** L105 : somme des rendez-vous du jour non annulés ; null sans rendez-vous. */
  dayTotalCents: number | null
  vehicleCount: number
  toFinish: { items: ToFinishItem[]; more: number } | null
}

/** Visites à terminer affichées avant « et N autres ». */
export const TO_FINISH_SHOWN = 5
/** Fenêtre (jours) des visites à terminer. */
export const TO_FINISH_DAYS = 30

const filled = (v: string | null | undefined) => Boolean(v && v.trim())
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`)
const daysBetween = (from: string, to: string) => Math.round((day(to).getTime() - day(from).getTime()) / 86_400_000)
const fr = (ymd: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(day(ymd))
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

const capitalize = (v: string) => v.charAt(0).toUpperCase() + v.slice(1)
/** `fr` pour une date affichée avec son jour : « 1er », pas « 1 ». */
const frDay = (ymd: string, options: Intl.DateTimeFormatOptions) => fr(ymd, options).replace(/(^| )1 /, "$11er ")

/** Montant compact : sans décimales quand il est rond. */
function money(cents: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100)
}

/** « Mardi 1er déc. à 9 h » */
function whenLabel(date: string, startTime: string): string {
  const d = frDay(date, { weekday: "long", day: "numeric", month: "short" })
  const [h, m] = startTime.split(":")
  return `${capitalize(d)} à ${Number(h)} h${m && m !== "00" ? ` ${m}` : ""}`
}

/** Du 1er à aujourd'hui, et les mêmes jours du mois précédent (limités à la fin de ce mois). */
export function samePeriod(today: string) {
  const monthStart = `${today.slice(0, 7)}-01`
  const lastDay = new Date(day(monthStart).getTime() - 86_400_000).toISOString().slice(0, 10)
  const prevMonth = lastDay.slice(0, 7)
  const sameDay = `${prevMonth}-${today.slice(8, 10)}`
  return { monthStart, monthEnd: today, prevStart: `${prevMonth}-01`, prevEnd: sameDay < lastDay ? sameDay : lastDay }
}

/** Date reçue dans l'URL de l'agenda : AAAA-MM-JJ réelle, sinon ignorée. */
export function parseCalendarDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const d = day(value)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null
}

/**
 * Le lien de réservation fonctionne toujours ; la page d'accueil du pro n'est
 * partagée que si elle est publiée et fait partie de son parcours.
 */
export function shouldShareReservation(p: {
  publishedPage: boolean
  intent: OnboardingIntentValue | null
  distributionMode: string | null
  customSiteKey: string | null
}): boolean {
  return (
    !p.publishedPage ||
    p.intent === "booking_only" ||
    p.intent === "custom_website" ||
    p.distributionMode === "widget" ||
    Boolean(p.customSiteKey)
  )
}

function setupSteps(data: TodayData, ctx: TodayContext): SetupStep[] {
  const s = data.settings
  const identity = filled(s.businessName) && filled(s.businessPhone) && filled(s.businessAddress)
  // Même règle que `getBookingSetupStatus` (section « Lieu »).
  const location =
    (s.mobileEnabled || s.workshopEnabled) &&
    (!s.mobileEnabled || s.hasBaseLocation) &&
    (!s.workshopEnabled || isWorkshopAddressComplete(s))
  const steps: SetupStep[] = [
    {
      key: "company",
      title: "Compléter mon entreprise",
      done: identity && location,
      href: ctx.href(`/admin/parametres?tab=${identity && !location ? "travel" : "business"}`),
    },
    {
      key: "service",
      title: "Créer ma première prestation",
      done: data.serviceCount > 0 && data.vehicleTypeCount > 0,
      href: ctx.href("/admin/prestations"),
    },
    { key: "hours", title: "Définir mes horaires", done: data.openDayCount > 0, href: ctx.href("/admin/parametres?tab=hours") },
  ]

  // « Page en ligne » : seulement si le parcours choisi passe par une page DetailFlow.
  const hasPage = !ctx.customSiteKey && ctx.distributionMode !== "widget"
  if (hasPage && ctx.intent === "public_page") {
    steps.push({ key: "page", title: "Mettre ma page en ligne", done: data.publishedPage, href: ctx.href("/admin/page-publique") })
  } else if (hasPage && ctx.intent === null) {
    steps.push({
      key: "page",
      title: "Compléter ma page en ligne",
      done: ctx.siteTextComplete && filled(s.businessPhone),
      href: ctx.href("/admin/parametres?tab=site"),
    })
  }

  // L116 : pas d'invitation à partager quand le profil du site sur mesure la masque.
  if (!getCustomSiteAdminProfile(ctx.customSiteKey).hideShareActions) {
    steps.push({ key: "share", title: "Partager votre lien", done: data.hasBooking, href: null })
  }
  return steps
}

/**
 * Ce que la facture créée depuis la réservation déduit : l'acompte PRÉVU
 * (`depositCents`), reçu ou non, et aucun autre paiement en ligne.
 */
function paymentNotes(depositCents: number, paidOnlineCents: number): string[] {
  const notes: string[] = []
  if (paidOnlineCents > depositCents) {
    notes.push(
      `La facture ne déduit pas ${money(paidOnlineCents - depositCents)} déjà payés en ligne : ne les encaissez pas une seconde fois.`,
    )
  } else if (depositCents > paidOnlineCents) {
    notes.push(
      `La facture déduit un acompte de ${money(depositCents)} non reçu en totalité en ligne : vérifiez que vous l'avez bien encaissé.`,
    )
  } else if (depositCents > 0) {
    notes.push(`L'acompte de ${money(depositCents)} payé en ligne est déjà déduit de la facture.`)
  }
  return notes
}

function appointment(b: TodayData["todayBookings"][number], data: TodayData, ctx: TodayContext): Appointment {
  // Lieu enregistré sur le rendez-vous, sinon réglage de l'entreprise.
  const atWorkshop = b.locationType ? b.locationType === "workshop" : !data.settings.mobileEnabled
  const vehicles = b.items.map((i) => [i.brand, i.model].filter(Boolean).join(" ").trim() || i.type || "").filter(Boolean)
  const services = b.items.map((i) => i.service ?? "").filter(Boolean)
  const address = !atWorkshop && filled(b.address) ? b.address : null
  // L74 : la carte cadeau compte comme déjà réglée (sinon double encaissement) ; la facture en déduit max(acompte, carte).
  const gift = Math.max(0, b.giftCents ?? 0)
  const settled = b.paidOnlineCents + gift
  const deducted = gift > 0 ? Math.min(b.totalCents, Math.max(b.depositCents, gift)) : b.depositCents
  return {
    id: b.id,
    time: b.startTime,
    name: displayPersonName(b.customerName),
    phone: filled(b.customerPhone) ? b.customerPhone : null,
    vehicle: Array.from(new Set(vehicles)).join(", ") || null,
    services: Array.from(new Set(services)).join(" · "),
    address,
    atWorkshop,
    mapsUrl: address ? buildMapsDirectionsUrl(address) : null,
    status: b.status,
    // Démonstration : terminer enverrait un e-mail et créerait une vraie facture.
    canFinish: b.status === "confirmed" && !b.isDemo,
    amountCents:
      data.settings.vatEnabled || settled > 0 || b.depositCents > 0 || b.totalCents <= 0 ? null : b.totalCents,
    paidOnlineCents: b.paidOnlineCents,
    paidInFull: !data.settings.vatEnabled && b.totalCents > 0 && settled >= b.totalCents,
    paymentNotes: paymentNotes(deducted, settled),
    href: ctx.href(`/admin/reservations/${b.id}`),
    finishHref: b.status === "confirmed" && !b.isDemo ? ctx.href(`/admin/reservations/${b.id}/fin-de-visite`) : null,
  }
}

/**
 * Montant prévu et véhicules du jour. La liste est bornée à TODAY_BOOKINGS_MAX (100)
 * rendez-vous par jour : au-delà (cas irréaliste), la somme ne compte que ces 100.
 */
function dayFigures(real: TodayBooking[]): Pick<TodayModel, "dayTotalCents" | "vehicleCount"> {
  return {
    dayTotalCents: real.length ? real.reduce((sum, b) => sum + Math.max(0, b.totalCents || 0), 0) : null,
    vehicleCount: real.reduce((n, b) => n + Math.max(1, b.items.length), 0),
  }
}

function toFinish(data: TodayData, ctx: TodayContext): TodayModel["toFinish"] {
  const f = data.toFinish
  if (!f || f.total <= 0 || f.items.length === 0) return null
  const items = f.items.slice(0, TO_FINISH_SHOWN).map((r) => ({
    id: r.id,
    name: displayPersonName(r.customerName),
    vehicle: r.vehicle?.trim() || null,
    date: fr(r.date, { day: "numeric", month: "short" }),
    href: ctx.href(`/admin/reservations/${r.id}/fin-de-visite`),
  }))
  return { items, more: Math.max(0, f.total - items.length) }
}

function suggestion(ctx: TodayContext): Suggestion | null {
  // L116 : site sur mesure => jamais de partage, « Voir mon site » à la place.
  if (!getCustomSiteAdminProfile(ctx.customSiteKey).hideShareActions) return { kind: "share" }
  return ctx.siteUrl ? { kind: "site", href: ctx.siteUrl } : null
}

/** « Depuis N jours » ; null si la date est inconnue. */
function age(since: string | null | undefined, today: string): string | null {
  if (!since) return null
  const days = daysBetween(since, today)
  return days > 0 ? `Depuis ${plural(days, "jour", "jours")}` : "Depuis aujourd'hui"
}

type Task = TodoItem & {
  /** Présent : la tâche peut devenir la carte principale. */
  card?: { title: string; detail: string | null; action?: string }
}

/** Tout ce qui attend le pro, de ce qui rapporte le plus à ce qui rapporte le moins. */
function tasks(data: TodayData, ctx: TodayContext, steps: SetupStep[]): Task[] {
  const items: Task[] = []
  const add = (n: number, path: string, task: Omit<Task, "href">) => {
    if (n > 0) items.push({ ...task, href: ctx.href(path) })
  }
  /** Client qui attend une réponse. */
  const reply = (key: string, n: number, one: string, many: string, path: string, since: string | null | undefined) => {
    const detail = age(since, data.today)
    add(n, path, {
      key,
      label: `${plural(n, one, many)} à traiter`,
      detail,
      action: "Répondre",
      card: { title: `${plural(n, one, many)} ${n > 1 ? "attendent" : "attend"} votre réponse`, detail },
    })
  }

  const { newCount, acceptedCount, quoteSentCount, firstActionId, since } = data.requests
  const actions = newCount + acceptedCount
  const requestPath = actions === 1 && firstActionId ? `/admin/demandes/${firstActionId}` : "/admin/demandes"
  reply("requests", actions, "demande spéciale", "demandes spéciales", requestPath, since)
  const subs = "/admin/abonnements-clients"
  reply("subscriptions", data.subscriptionRequests, "demande d'abonnement", "demandes d'abonnement", subs, data.subscriptionSince)
  reply("cancellations", data.cancellationRequests, "demande de résiliation", "demandes de résiliation", subs, data.cancellationSince)

  const { count, cents, currencies, firstId } = data.unpaid
  const invoices = plural(count, "facture", "factures")
  // Plusieurs devises (ou une autre que l'euro) : aucun total, aucune conversion.
  const total =
    currencies.length === 1 && currencies[0] === "EUR"
      ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100)
      : null
  const unpaidAge = age(data.unpaid.since, data.today)
  add(count, count === 1 && firstId ? `/admin/factures/${firstId}` : "/admin/factures", {
    key: "unpaid",
    label: `${invoices} à encaisser${total ? ` · ${total}` : ""}`,
    detail: unpaidAge,
    action: "Encaisser",
    card: total
      ? { title: `${total} à encaisser`, detail: unpaidAge ? `${invoices} · ${unpaidAge.toLowerCase()}` : invoices }
      : { title: `${invoices} à encaisser`, detail: unpaidAge },
  })

  const deposits = data.pendingDeposit
  const depositLabel = `${plural(deposits, "réservation", "réservations")} à confirmer`
  const depositAge = age(data.pendingDepositSince, data.today)
  // Dire que l'acompte manque : confirmer sans l'avoir reçu le ferait quand même déduire de la facture.
  const depositState = (data.lateDepositCount ?? 0) > 0 ? "Acompte en retard" : "Acompte en attente"
  const depositDetail = [depositState, depositAge?.toLowerCase()].filter(Boolean).join(" · ")
  add(deposits, deposits === 1 && data.pendingDepositId ? `/admin/reservations/${data.pendingDepositId}` : "/admin/reservations", {
    key: "deposits",
    label: depositLabel,
    detail: depositDetail,
    action: "Vérifier",
    card: { title: depositLabel, detail: depositDetail },
  })

  if (data.hasBooking && !data.settings.billingConfirmed) {
    const label = "Facturation à compléter"
    const detail = "Vos infos légales et votre TVA"
    add(1, "/admin/parametres?tab=invoicing", { key: "billing", label, detail, action: "Compléter", card: { title: label, detail } })
  }
  // Compte établi : un réglage manquant devient une simple tâche (lien déjà résolu).
  if (data.hasBooking) {
    for (const s of steps) {
      if (s.done || !s.href) continue
      const action = s.key === "page" ? "Ouvrir" : "Régler"
      const detail = "À compléter"
      items.push({ key: `setup-${s.key}`, label: s.title, detail, action, href: s.href, card: { title: s.title, detail } })
    }
  }

  // L106 : la liste par véhicule remplace la relance « 60 jours » quand elle a des entrées (jamais deux relances).
  const rebook = data.rebookCount ?? 0
  const rebookLabel = `À relancer (${rebook})`
  const rebookDetail = "Clients à recontacter"
  add(rebook, "/admin/calendrier/a-relancer", {
    key: "relaunch",
    label: rebookLabel,
    detail: rebookDetail,
    action: "Voir",
    card: { title: rebookLabel, detail: rebookDetail },
  })

  const lapsed = rebook > 0 ? 0 : (data.lapsed?.count ?? 0)
  const lapsedLabel = `${plural(lapsed, "client", "clients")} à relancer`
  const lapsedDetail = `Sans visite depuis plus de ${RELAUNCH_AFTER_DAYS} jours`
  add(lapsed, "/admin/clients?relance=1", {
    key: "relaunch",
    label: lapsedLabel,
    detail: lapsedDetail,
    action: "Voir",
    card: { title: lapsedLabel, detail: lapsedDetail, action: "Voir les clients" },
  })
  add(data.leadsDue, "/admin/leads?due=1", {
    key: "leads",
    label: `${plural(data.leadsDue, "prospect", "prospects")} à relancer`,
    detail: null,
    action: "Voir",
  })
  // Un devis envoyé attend le client : en bas, jamais en carte principale.
  add(quoteSentCount, "/admin/demandes", {
    key: "quotes",
    label: `${quoteSentCount} devis en attente de réponse`,
    detail: null,
    action: "Voir",
  })
  return items
}

function weekDays(data: TodayData, ctx: TodayContext): WeekDay[] {
  const counts = new Map((data.week ?? []).map((d) => [d.date, d.count]))
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(day(data.today).getTime() + i * 86_400_000).toISOString().slice(0, 10)
    const count = counts.get(date) ?? 0
    return {
      date,
      weekday: fr(date, { weekday: "short" }),
      day: String(Number(date.slice(8, 10))),
      count,
      label: `${fr(date, { weekday: "long", day: "numeric", month: "long" })} : ${count || "aucun"} rendez-vous`,
      href: ctx.href(`/admin/calendrier?date=${date}`),
    }
  })
}

function figures(f: TodayFigures, ctx: TodayContext): { figures: Figure[] | null; traffic: string | null } {
  const collected = (start: string, end: string) =>
    computeMonthlyFinancials({ invoicedRevenueCents: 0, productCostsCents: 0, payments: f.payments, start, end })
      .collectedNetCents
  const paid = collected(f.monthStart, f.monthEnd)
  const prevPaid = collected(f.prevStart, f.prevEnd)
  // L132 : plus de plage brute ; bornes inchangées (`samePeriod`).
  const before = (v: string) => `${v} le mois dernier à la même date`
  const traffic =
    f.visits30 > 0 || f.onlineBookings30 > 0
      ? `${f.visits30.toLocaleString("fr-FR")} ${f.visits30 > 1 ? "visiteurs" : "visiteur"} · ${plural(f.onlineBookings30, "réservation", "réservations")} sur 30 jours`
      : null

  if (![f.revenueCents, f.prevRevenueCents, f.bookings, f.prevBookings, paid, prevPaid].some((n) => n !== 0)) {
    return { figures: null, traffic }
  }

  const list: Figure[] = [
    {
      label: "Facturé",
      caption: "facturé ce mois-ci",
      value: money(f.revenueCents),
      previous: before(money(f.prevRevenueCents)),
      hint: "Factures payées dont la prestation (à défaut l'émission) date du 1er du mois à aujourd'hui, moins les avoirs.",
    },
  ]
  if (ctx.paymentsEnabled || paid !== 0 || prevPaid !== 0) {
    list.push({
      label: "Encaissé",
      caption: "encaissé ce mois-ci",
      value: money(paid),
      previous: before(money(prevPaid)),
      hint: "Paiements en ligne reçus du 1er du mois à aujourd'hui, avant frais Stripe, moins les remboursements.",
    })
  }
  list.push({
    label: "RDV",
    caption: "rendez-vous ce mois-ci",
    value: String(f.bookings),
    previous: before(String(f.prevBookings)),
    hint: "Rendez-vous du 1er du mois à aujourd'hui, hors annulés.",
  })
  return { figures: list, traffic }
}

export function buildTodayModel(data: TodayData, ctx: TodayContext): TodayModel {
  const steps = setupSteps(data, ctx)
  // La liste de démarrage s'arrête à la première vraie réservation.
  const setup =
    data.hasBooking || steps.every((s) => s.done) ? null : { steps, doneCount: steps.filter((s) => s.done).length }

  const list = data.todayBookings.map((b) => appointment(b, data, ctx))
  const next = list.find((a) => a.status !== "completed") ?? null
  const dayModel = list.length > 0 ? { next, list } : null

  // Compte qui démarre sans aucun rendez-vous : seule la liste d'étapes a du sens.
  // L116 : sans étape restante (partage masqué), le haut d'écran reste affiché.
  const idle = !next && (setup === null || list.length > 0 || data.nextBooking !== null)
  const nb = idle ? data.nextBooking : null

  const all = tasks(data, ctx, steps)
  // « Vos premiers pas » prend la place de la carte principale.
  const top = setup ? undefined : all.find((t) => t.card)
  const main: MainCard | null = top?.card
    ? { key: top.key, title: top.card.title, detail: top.card.detail, action: top.card.action ?? top.action, href: top.href }
    : null

  const stats = data.figures ? figures(data.figures, ctx) : { figures: null, traffic: null }

  return {
    dateLabel: capitalize(frDay(data.today, { weekday: "long", day: "numeric", month: "long" })),
    setup,
    day: dayModel,
    upcoming: nb
      ? {
          when: whenLabel(nb.date, nb.startTime),
          detail: [Array.from(new Set(nb.services)).join(" · "), displayPersonName(nb.customerName)].filter(Boolean).join(", "),
          href: ctx.href(`/admin/reservations/${nb.id}`),
        }
      : null,
    suggestion: idle && !nb ? suggestion(ctx) : null,
    week: next || idle ? weekDays(data, ctx) : null,
    main,
    // L'élément mis en carte principale n'est pas répété.
    todo: all.filter((t) => t !== top).map(({ key, label, detail, action, href }) => ({ key, label, detail, action, href })),
    figures: stats.figures,
    traffic: stats.traffic,
    shareUrl: ctx.shareUrl,
    hideShare: getCustomSiteAdminProfile(ctx.customSiteKey).hideShareActions,
    // Vrais rendez-vous du jour seulement : ni annulés, ni démonstration (comme la tournée).
    ...dayFigures(data.todayBookings.filter((b) => b.status !== "cancelled" && !b.isDemo)),
    toFinish: toFinish(data, ctx),
  }
}

/* ------------------------------------------------------------------------- */
/*  « Terminer et encaisser » : enchaîne deux actions serveur existantes.     */
/* ------------------------------------------------------------------------- */

export type FinishResult =
  | { ok: true; invoiceId: number }
  /** `completed` : la visite est déjà terminée (ne pas rejouer le changement de statut). */
  | { ok: false; completed: boolean; error: string }

export async function finishAndInvoice(
  bookingId: number,
  actions: {
    updateStatus: (id: number, status: "completed") => Promise<{ ok: boolean; error?: string }>
    createInvoice: (id: number) => Promise<{ ok: boolean; error?: string; data?: { invoiceId: number } }>
  },
): Promise<FinishResult> {
  let completed = false
  try {
    const status = await actions.updateStatus(bookingId, "completed")
    if (!status.ok) return { ok: false, completed, error: status.error ?? "La visite n'a pas pu être terminée." }
    completed = true
    const invoice = await actions.createInvoice(bookingId)
    if (!invoice.ok || !invoice.data) {
      return { ok: false, completed, error: invoice.error ?? "La facture n'a pas pu être créée." }
    }
    return { ok: true, invoiceId: invoice.data.invoiceId }
  } catch {
    return { ok: false, completed, error: "Une erreur est survenue. Vérifiez la réservation avant de réessayer." }
  }
}
