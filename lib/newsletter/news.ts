/**
 * L109 — Liste versionnée des nouveautés DetailFlow (page /nouveautes + e-mail).
 *
 * Le serveur ne lit ni Git ni `docs/` : cette liste est la source. Une nouveauté
 * n'est ajoutée ici que dans la branche de son lot ; elle n'est donc en ligne
 * qu'une fois le lot fusionné sur main. Textes repris de la section
 * « ## Pour les clients » de la fiche du lot (2 lignes, sans jargon, aucune
 * mention d'outil interne). Les identifiants déjà envoyés sont mémorisés en base.
 */

export type NewsItem = {
  /** Identifiant stable = numéro du lot (ex. « L97 »). Ne jamais le réutiliser. */
  id: string
  /** Date de mise en ligne (AAAA-MM-JJ). */
  date: string
  title: string
  body: string
  /** Chemin d'une capture sous /public (facultatif, aucune au départ). */
  image?: string
}

/** Ordre : la plus récente en premier ; à date égale, l'ordre de la liste fait foi. */
export const NEWS: readonly NewsItem[] = [
  {
    id: "L115",
    date: "2026-11-28",
    title: "Remboursez depuis votre espace",
    body: "Remboursez vous-même, en totalité ou en partie, le paiement en ligne d'une réservation. Les frais Stripe ne sont pas rendus.",
  },
  {
    id: "L118",
    date: "2026-11-28",
    title: "Votre carte de visite digitale",
    body: "Une carte à votre nom, avec un QR code à montrer à vos clients.",
  },
  {
    id: "L122",
    date: "2026-11-28",
    title: "Vos prestations dans l'ordre voulu",
    body: "Montez ou descendez vos prestations : votre page de réservation suit le même ordre.",
  },
  {
    id: "L123",
    date: "2026-11-28",
    title: "DetailFlow sur l'écran d'accueil de votre téléphone",
    body: "Ajoutez-le en quelques gestes : il s'ouvre en plein écran, comme une application.",
  },
  {
    id: "L97",
    date: "2026-11-27",
    title: "Des réglages enfin faciles à trouver",
    body: "Vos paramètres sont regroupés par sujet : entreprise, disponibilités, page de réservation, paiements, messages.",
  },
  {
    id: "L96",
    date: "2026-11-27",
    title: "Un écran « Aujourd'hui » plus clair",
    body: "Votre prochain rendez-vous apparaît en premier, avec ce qu'il reste à traiter.",
  },
  {
    id: "L82",
    date: "2026-11-27",
    title: "Votre agenda iPhone ou Google relié",
    body: "Vos rendez-vous s'affichent sur votre téléphone, et vos moments occupés bloquent les créneaux.",
  },
  {
    id: "L77",
    date: "2026-11-27",
    title: "Tout retrouver plus vite",
    body: "Une navigation réorganisée et une recherche qui ouvre directement le bon réglage.",
  },
  {
    id: "L75",
    date: "2026-11-24",
    title: "Des heures de début fixes",
    body: "Choisissez par exemple 8 h et 13 h le samedi : seuls ces départs sont proposés.",
  },
  {
    id: "L73",
    date: "2026-11-24",
    title: "La première date libre, tout de suite",
    body: "Quand votre planning est plein, vos clients voient directement le premier jour disponible.",
  },
]

/** Nouveautés triées, la plus récente d'abord (tri stable). */
export function listNews(items: readonly NewsItem[] = NEWS): NewsItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.date === b.item.date ? a.index - b.index : a.item.date < b.item.date ? 1 : -1))
    .map(({ item }) => item)
}

/** Nombre maximal de nouveautés reprises dans un e-mail. */
export const MAX_NEWS_PER_EMAIL = 4

/** Premier e-mail : les nouveautés les plus utiles, dans cet ordre (fiche L109, décision du 28/11). */
export const FIRST_EMAIL_IDS: readonly string[] = ["L82", "L123", "L115", "L75"]
/** Le premier e-mail ne reprend aucune nouveauté plus ancienne. */
export const FIRST_EMAIL_MAX_AGE_DAYS = 30

function parisDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

/**
 * Nouveautés jamais envoyées (`all`) et celles affichées dans l'e-mail (`shown`, 4 au maximum).
 * `all` commence toujours par `shown`, dans le même ordre (voir `newsIdsInEmail`).
 * Premier envoi : la liste `FIRST_EMAIL_IDS` parmi les 30 derniers jours ; à défaut, les plus récentes de ces 30 jours.
 * Envois suivants : les plus récentes.
 */
export function pickFreshNews(
  sentIds: Iterable<string>,
  items: readonly NewsItem[] = NEWS,
  today: string = parisDay(new Date()),
): { all: NewsItem[]; shown: NewsItem[] } {
  const sent = new Set(sentIds)
  const fresh = listNews(items).filter((item) => !sent.has(item.id))
  let candidates = fresh
  if (sent.size === 0) {
    const oldest = new Date(Date.parse(today) - FIRST_EMAIL_MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10)
    const recent = fresh.filter((item) => item.date >= oldest)
    const useful = FIRST_EMAIL_IDS.flatMap((id) => recent.filter((item) => item.id === id))
    candidates = useful.length ? useful : recent
  }
  const shown = candidates.slice(0, MAX_NEWS_PER_EMAIL)
  return { all: [...shown, ...fresh.filter((item) => !shown.includes(item))], shown }
}

/**
 * Identifiants des nouveautés réellement présentes dans l'e-mail d'une campagne.
 * `newsIds` est enregistré dans le même ordre que l'e-mail (les `shownCount` premières y figurent) ;
 * les suivantes sont seulement marquées envoyées et restent sur la page.
 */
export function newsIdsInEmail(newsIds: readonly string[], shownCount: number): string[] {
  return shownCount > 0 ? newsIds.slice(0, shownCount) : [...newsIds]
}

/** Date lisible en français (ex. « 27 novembre 2026 »). */
export function formatNewsDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number)
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}
