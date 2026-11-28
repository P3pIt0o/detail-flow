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

/** Nouveautés jamais envoyées (toutes) et celles affichées dans l'e-mail (4 plus récentes au maximum). */
export function pickFreshNews(
  sentIds: Iterable<string>,
  items: readonly NewsItem[] = NEWS,
): { all: NewsItem[]; shown: NewsItem[] } {
  const sent = new Set(sentIds)
  const all = listNews(items).filter((item) => !sent.has(item.id))
  return { all, shown: all.slice(0, MAX_NEWS_PER_EMAIL) }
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
