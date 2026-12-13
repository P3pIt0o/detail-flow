/**
 * L121 — conseils de terrain pour la prospection (fichier PUR).
 *
 * Recopiés de docs/lots/L121-medias/conseils-prospection.json (le dossier médias
 * n'est jamais envoyé sur GitHub). Retours de detailers indépendants, anonymisés
 * et reformulés : des conseils pratiques, jamais des garanties de résultat ; les
 * chiffres cités sont des exemples individuels.
 */
import type { ProspectStage } from "./stages"
import type { ProspectTarget } from "./targets"

export const CONSEILS_SOURCE_NOTE = "Retour de detailers, sans garantie de résultat."

export const CIBLES_PRO: Record<ProspectTarget, { cible: string; pourquoi: string }> = {
  garages: {
    cible: "Garages multimarques indépendants",
    pourquoi: "Moins souvent déjà équipés qu'une concession de marque ; besoin régulier de préparation avant livraison.",
  },
  dealers: {
    cible: "Revendeurs de véhicules d'occasion",
    pourquoi: "Chaque véhicule vendu doit être présenté propre ; volume régulier.",
  },
  rentals: {
    cible: "Loueurs et sociétés de reprise ou de vente de véhicules",
    pourquoi: "Rotation de véhicules, contrats longs possibles (un membre cite un contrat de 3 ans avec un loueur).",
  },
  inspection: {
    cible: "Centres de contrôle technique, vitrage automobile",
    pourquoi: "Ne peuvent pas faire de publicité pour vous : il faut passer les voir pour qu'ils pensent à vous et vous recommandent.",
  },
  glass: {
    cible: "Centres de contrôle technique, vitrage automobile",
    pourquoi: "Ne peuvent pas faire de publicité pour vous : il faut passer les voir pour qu'ils pensent à vous et vous recommandent.",
  },
  fleets: {
    cible: "Entreprises avec flotte (artisans, agences d'intérim, d'assurance, immobilières, cabinets médicaux)",
    pourquoi: "Véhicules de service à entretenir ; le dirigeant compare votre prix au coût d'un salarié qui le ferait.",
  },
  taxis: {
    cible: "Chauffeurs VTC et taxis",
    pourquoi: "Véhicule = outil de travail, besoin fréquent d'intérieur impeccable.",
  },
}

/** Une concession qui recrute des préparateurs (conseil général, sans code d'activité dédié). */
export const CIBLE_CONCESSIONS = {
  cible: "Concessions qui cherchent des préparateurs",
  pourquoi: "Celles qui recrutent sont souvent en difficulté : proposer de les dépanner.",
}

export const APPROCHE: readonly string[] = [
  "Allez sur place et discutez : un flyer déposé sans échange est vite oublié ; un commerçant qui vous connaît vous recommande lui-même.",
  "Revenez : beaucoup de refus au début, cartes déposées sans rappel… un seul oui peut lancer l'activité.",
  "Appelez ou écrivez (e-mail, message Instagram) après la visite, en rappelant votre passage.",
  "Commencez par votre entourage pour vos premières réalisations et vos premières photos.",
  "Évitez les messages identiques envoyés en masse sur les réseaux : des comptes ont été bloqués pour démarchage.",
]

export const OFFRE_PRO: readonly string[] = [
  "Proposez une préparation complète : nettoyage + contrôle des niveaux et de la pression des pneus. 10 minutes de plus pour vous, une vraie tranquillité pour le garage.",
  "Mettez en avant votre réactivité : les garages apprécient un detailer qui prend une voiture à midi pour une livraison à 16 h.",
  "Un tarif pro se justifie par le volume assuré chaque mois ; présentez-le comme un forfait mensuel.",
  "Face à un dirigeant qui compare au coût d'un salarié, montrez ce qu'il gagne : temps de ses équipes, rendu, régularité.",
]

export const CONTRAT_PRO: readonly string[] = [
  "Faites un accord écrit, même simple : prestations, prix, fréquence.",
  "Fixez un délai de paiement court (par exemple tous les 15 jours) et une majoration en cas de retard : plusieurs membres ont attendu 2 à 3 mois leurs paiements.",
  "Prévoyez un préavis de rupture pour ne pas perdre le client du jour au lendemain.",
  "Gardez une preuve de l'accord (contrat signé, e-mail de confirmation).",
]

export const PARTICULIERS: readonly string[] = [
  "Fiche Google et avis : laissez dans la voiture une petite carte « Votre avis compte » avec un lien direct.",
  "Cartes de visite claires : écrivez ce que vous faites (intérieur, extérieur, à domicile…), pas seulement votre nom.",
  "Publicités Meta : parlez de votre ville dès le début, montrez votre travail et dites ce que vous faites. Avec le prix : moins de contacts mais mieux qualifiés ; sans le prix : plus de contacts à convertir vous-même.",
  "Pas de grille de prix détaillée sur un flyer : un prix « à partir de » suffit, le reste se voit sur votre page de réservation.",
  "Un site simple vaut mieux qu'un site compliqué qui fait fuir les clients.",
]

/** Conseils adaptés à chaque étape (fiche : « À contacter » → aller sur place ; « Devis envoyé » → relancer, réactivité). */
const BY_STAGE: Record<ProspectStage, readonly string[]> = {
  to_contact: [APPROCHE[0], APPROCHE[3]],
  contacted: [APPROCHE[2], APPROCHE[1]],
  interested: [OFFRE_PRO[0], OFFRE_PRO[2], OFFRE_PRO[3]],
  quote_sent: [OFFRE_PRO[1], APPROCHE[1]],
  client: [CONTRAT_PRO[0], CONTRAT_PRO[1], CONTRAT_PRO[2], CONTRAT_PRO[3]],
}

function pick(list: readonly string[], seed: number): string {
  const i = Math.abs(Math.trunc(Number.isFinite(seed) ? seed : 0)) % list.length
  return list[i]
}

/** Un conseil pour l'étape ; `seed` (ex. id du prospect) fait varier le conseil sans hasard. */
export function tipForStage(stage: ProspectStage, seed = 0): string {
  return pick(BY_STAGE[stage], seed)
}

/** Conseil « particuliers » affiché dans Performance (varie selon le jour). */
export function particulierTip(seed = 0): string {
  return pick(PARTICULIERS, seed)
}
