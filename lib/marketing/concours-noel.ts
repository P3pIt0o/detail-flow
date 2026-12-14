/**
 * Concours de Noël 2026 (@detailfl0w) : dates de publication de la page et du bandeau.
 * La page /concours n'existe pour personne avant l'ouverture (404), puis reste en ligne
 * avec un message « participations closes » après la fin. Heure de Paris.
 */
export const CONCOURS_OUVERTURE = Date.parse("2026-12-14T17:30:00+01:00") // 14/12 Clément : lancement par le reel de 17 h 30
export const CONCOURS_FIN = Date.parse("2026-12-24T18:00:00+01:00") // 14/12 Clément : fin 18 h, gagnant révélé à 19 h
/** Le bandeau de la page d'accueil disparaît après l'annonce du gagnant. */
export const CONCOURS_BANDEAU_FIN = Date.parse("2026-12-25T00:00:00+01:00")

export function concoursPublie(now: number = Date.now()): boolean {
  return now >= CONCOURS_OUVERTURE
}

export function concoursOuvert(now: number = Date.now()): boolean {
  return now >= CONCOURS_OUVERTURE && now <= CONCOURS_FIN
}

export function bandeauConcoursVisible(now: number = Date.now()): boolean {
  return now >= CONCOURS_OUVERTURE && now < CONCOURS_BANDEAU_FIN
}
