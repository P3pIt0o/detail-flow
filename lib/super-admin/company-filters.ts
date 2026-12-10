/**
 * L157 — Filtres, recherche et chiffres de la liste « Toutes les entreprises »
 * du super-admin. Fonctions PURES calculées sur les lignes déjà lues par
 * `listCompanies()` (aucune requête, aucune action serveur).
 */

export type FilterableCompany = {
  name: string
  slug: string
  ownerEmail: string | null
  createdAt: Date | string
  bookingCount: number
  billingMode: string | null
  subscriptionStatus: string | null
}

export type CompanyFilter = "all" | "new" | "no-booking" | "paid" | "lifetime"

export const COMPANY_FILTERS: Array<{ key: CompanyFilter; label: string }> = [
  { key: "all", label: "Toutes" },
  { key: "new", label: "Nouvelles" },
  { key: "no-booking", label: "Sans réservation" },
  { key: "paid", label: "Payantes" },
  { key: "lifetime", label: "Lifetime" },
]

const DAY_MS = 24 * 60 * 60 * 1000
export const NEW_WINDOW_DAYS = 7
export const IDLE_ALERT_DAYS = 2
export const NO_SERVICE_ALERT = "Prestations pas encore renseignées. Lui proposer de le faire à sa place ?"
export const NO_BOOKING_ALERT = "Aucune réservation 2 jours après la création. Lui proposer son aide ?"

const time = (d: Date | string) => new Date(d).getTime()

/** Créée il y a moins de 7 jours. */
export function isNewCompany(c: Pick<FilterableCompany, "createdAt">, now: number = Date.now()): boolean {
  return now - time(c.createdAt) < NEW_WINDOW_DAYS * DAY_MS
}

const parisDay = (t: number) => new Date(t).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })

/** Créée aujourd'hui (date civile, heure de Paris). */
export function isCreatedToday(c: Pick<FilterableCompany, "createdAt">, now: number = Date.now()): boolean {
  return parisDay(time(c.createdAt)) === parisDay(now)
}

/** Lifetime commercial : le mode de facturation, jamais la génération de licence. */
export function isLifetimeCompany(c: Pick<FilterableCompany, "billingMode">): boolean {
  return c.billingMode === "lifetime"
}

/** Payante : Lifetime ou abonnement actif (FOUNDER, bêta, essai et plan attribué à la main exclus). */
export function isPaidCompany(c: Pick<FilterableCompany, "billingMode" | "subscriptionStatus">): boolean {
  return isLifetimeCompany(c) || c.subscriptionStatus === "active"
}

/** Alerte douce : aucune prestation, ou aucune réservation 2 jours après la création. */
export function attentionMessage(
  c: Pick<FilterableCompany, "createdAt" | "bookingCount"> & { serviceCount: number },
  now: number = Date.now(),
): string | null {
  if (Number(c.serviceCount) === 0) return NO_SERVICE_ALERT
  const idle = Number(c.bookingCount) === 0 && now - time(c.createdAt) >= IDLE_ALERT_DAYS * DAY_MS
  return idle ? NO_BOOKING_ALERT : null
}

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
}

export function filterCompanies<T extends FilterableCompany>(
  list: T[],
  filter: CompanyFilter,
  query: string,
  now: number = Date.now(),
): T[] {
  const q = normalize(query)
  return list.filter((c) => {
    if (q && !normalize(`${c.name} ${c.slug} ${c.ownerEmail ?? ""}`).includes(q)) return false
    switch (filter) {
      case "new":
        return isNewCompany(c, now)
      case "no-booking":
        return Number(c.bookingCount) === 0
      case "paid":
        return isPaidCompany(c)
      case "lifetime":
        return isLifetimeCompany(c)
      default:
        return true
    }
  })
}

export function companyCounters(list: FilterableCompany[], now: number = Date.now()) {
  return {
    total: list.length,
    recent: list.filter((c) => isNewCompany(c, now)).length,
    withoutBooking: list.filter((c) => Number(c.bookingCount) === 0).length,
  }
}

/** Initiales (2 lettres max) pour la pastille de la carte. */
export function companyInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
}

/**
 * Lien de réservation de la carte (« Copier le lien », « Ouvrir sa page de
 * réservation ») : `/r/<slug>` pour toute entreprise ni suspendue ni archivée,
 * quel que soit le type de site ; sinon l'adresse de présentation.
 */
export function cardPublicUrl(presentationUrl: string, shortLink: string, linkOpen: boolean): string {
  return linkOpen ? shortLink : presentationUrl
}

/** Page publique du detailer vue du super-admin : `/r/<slug>` (décision de Clément du 09/12). `/book/<slug>` reste inchangé. */
export function publicPageUrl(slug: string, origin: string): string {
  return `${origin.replace(/\/+$/, "")}/r/${slug}`
}

/** Lien « Envoyer un message » : e-mail du compte, sinon téléphone ; jamais d'envoi automatique. */
export function contactHref(email: string | null | undefined, companyName: string, phone?: string | null): string | null {
  const to = (email ?? "").trim()
  // `? & # %` refusés : ils permettraient d'ajouter des en-têtes au mailto.
  if (!to || !/^[^\s@<>"',;?&#%]+@[^\s@<>"',;?&#%]+$/.test(to)) {
    const tel = (phone ?? "").replace(/[\s.\-()/]/g, "")
    return /^\+?\d{8,15}$/.test(tel) ? `tel:${tel}` : null
  }
  const subject = encodeURIComponent(`Votre espace DetailFlow — ${companyName}`)
  return `mailto:${to}?subject=${subject}`
}
