/**
 * FAQ de la landing — réponses vérifiées dans le code (aucune promesse d'une
 * fonctionnalité non livrée). Partagée entre le composant FAQ et le JSON-LD.
 * Montants dérivés de `lib/pricing/plans.ts` (L41 : aucun prix en dur ici).
 */
import { isAllInYearlyConfigured } from "@/lib/billing/config"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"
import {
  ALL_IN_OFFER_NAME,
  COMMISSION_DISPLAY,
  LAUNCH_PRICE_COPY,
  LEGACY_COMMERCIAL_PLANS,
  getCommercialPlansAt,
  isLaunchPeriod,
} from "@/lib/pricing/plans"

type Faq = { q: string; a: string }

const SMS_INCLUDED = SMS_MONTHLY_INCLUDED_BY_PLAN.ENTERPRISE ?? 0

/** Questions identiques quel que soit le réglage `OFFRE_UNIQUE`. */
const COMMON_FAQ: Faq[] = [
  {
    q: "DetailFlow est-il réservé au detailing automobile ?",
    a: "DetailFlow est conçu pour les professionnels du detailing et du nettoyage automobile : catégories de véhicules, prix et durées par véhicule, options, atelier et déplacement. Toute entreprise qui fonctionne par prestations et rendez-vous sur des véhicules peut l'utiliser.",
  },
  {
    q: "Mes clients peuvent-ils réserver directement ?",
    a: "Oui. Vos clients réservent depuis votre site DetailFlow, depuis un lien de réservation à partager ou depuis le tunnel intégré à votre propre site. Seuls les créneaux réellement disponibles leur sont proposés.",
  },
  {
    q: "Puis-je gérer mes prestations et mes tarifs ?",
    a: "Oui. Chaque prestation a un prix et une durée par type de véhicule, avec des options qui ajoutent un supplément de prix et de temps. Le site et la réservation se mettent à jour dès que vous modifiez une prestation.",
  },
  {
    q: "Puis-je demander un acompte ?",
    a: "Oui. Vous choisissez : pas d'acompte, un montant fixe ou un pourcentage. Le paiement en ligne passe par Stripe une fois votre compte connecté ; vous pouvez aussi indiquer vos propres modalités de règlement.",
  },
  {
    q: "Puis-je gérer un atelier et des déplacements ?",
    a: "Oui. Vous indiquez l'adresse de votre atelier, les kilomètres offerts, le prix au kilomètre et la distance maximale. Les frais de déplacement s'ajoutent automatiquement au total.",
  },
  {
    q: "Puis-je personnaliser mon site ?",
    a: "Oui, depuis l'administration : logo, couleurs, textes, sections affichées, prestations, galerie avant/après, avis et coordonnées. Aucune compétence technique n'est nécessaire.",
  },
]

const MOBILE_FAQ: Faq = {
  q: "Est-ce utilisable sur mobile ?",
  a: "Oui. DetailFlow est une application web responsive : le site, la réservation et l'administration fonctionnent sur smartphone, et l'espace pro peut être ajouté à l'écran d'accueil.",
}

const COMMISSION_QUESTION = "Comment fonctionne la commission DetailFlow ?"
const COMMISSION_FREE = `Vous ne payez une commission DetailFlow que sur l'offre Essentiel, lorsque vous encaissez en ligne : ${COMMISSION_DISPLAY.essentielRate}, plafonnée à ${COMMISSION_DISPLAY.essentielMonthlyCap}/mois.`

/** Textes d'avant L112 (retour en arrière). Noms et prix lus dans l'ancienne grille. */
function legacyFaq(): Faq[] {
  const [, pro, performance, team] = LEGACY_COMMERCIAL_PLANS
  return [
    ...COMMON_FAQ,
    {
      q: "Puis-je utiliser mon propre domaine ?",
      a: "Oui, un domaine peut déjà être relié sur demande, avec notre accompagnement. La gestion autonome du domaine personnalisé depuis votre espace arrive bientôt.",
    },
    MOBILE_FAQ,
    {
      q: "Combien coûte DetailFlow ?",
      a: `Essentiel est gratuit et disponible dès maintenant. ${pro.name} coûte ${pro.price}/mois avec 30 jours gratuits et est également disponible. Les offres ${performance.name} et ${team.name} sont présentées dans la section Tarifs et seront bientôt disponibles. Les automatisations avancées (rappels d'entretien, relances de devis et de clients, remerciements) sont incluses dans l'offre ${performance.name}. Marketing avancé, Campagnes et relances clients et Domaine personnalisé sont en préparation et ne sont incluses dans aucune offre actuellement.`,
    },
    {
      q: "Les SMS sont-ils inclus ?",
      a: `Essentiel n'inclut aucun SMS mensuel, mais vous pouvez acheter des packs SMS. ${pro.name} crédite ${SMS_MONTHLY_INCLUDED_BY_PLAN.PRO} SMS chaque mois, avec la possibilité d'acheter des packs supplémentaires.`,
    },
    {
      q: COMMISSION_QUESTION,
      a: `${COMMISSION_FREE} ${pro.name}, ${performance.name} et ${team.name} : ${COMMISSION_DISPLAY.paidPlansRate} de commission. Les frais Stripe restent distincts.`,
    },
  ]
}

/** FAQ à l'instant `at` : les prix de l'offre unique changent à la bascule (L138, lib/pricing/plans.ts). */
export function getLandingFaq(at: Date): Faq[] {
  if (!OFFRE_UNIQUE) return legacyFaq()
  const offer = getCommercialPlansAt(at)[1]
  const price = offer.price
  const launch = isLaunchPeriod(at)
  const launchNote = launch
    ? ` ${LAUNCH_PRICE_COPY.guarantee}, ${LAUNCH_PRICE_COPY.condition}. ${LAUNCH_PRICE_COPY.next}.`
    : ""
  // Annuel annoncé seulement si son Price est configuré pour le tarif en cours.
  const yearly: Faq[] = isAllInYearlyConfigured(process.env, launch)
    ? [
        {
          q: "Puis-je payer à l'année ?",
          a: `Oui : ${offer.yearly!.price} par an, soit 2 mois offerts. Le paiement mensuel reste proposé par défaut.`,
        },
      ]
    : []
  return [
    ...COMMON_FAQ,
    {
      q: "Puis-je utiliser mon propre domaine ?",
      a: `Oui, avec l'offre ${ALL_IN_OFFER_NAME} : vous reliez depuis votre espace un sous-domaine d'un nom que vous possédez déjà, par exemple reservation.monentreprise.fr.`,
    },
    MOBILE_FAQ,
    {
      q: "Combien coûte DetailFlow ?",
      a: `Essentiel est gratuit. L'offre ${ALL_IN_OFFER_NAME} coûte ${price}/mois tout compris, avec 30 jours gratuits.${launchNote}`,
    },
    {
      q: `Que comprend l'offre à ${price} ?`,
      a: `Toutes les fonctionnalités disponibles : Flow, votre assistant, réservation et site, domaine personnalisé, agenda et tournée, boutique partenaires, ${SMS_INCLUDED} SMS offerts par mois, paiements en ligne sans commission DetailFlow, devis et factures illimités, prospects et statistiques. Les nouveautés annoncées « arrive bientôt » y seront ajoutées sans supplément.`,
    },
    ...yearly,
    {
      q: "Que devient mon abonnement actuel ?",
      a: "Vous gardez votre prix et recevez tout. Vous n'avez rien à faire.",
    },
    {
      q: "Les SMS sont-ils inclus ?",
      a: `Essentiel n'inclut aucun SMS mensuel (packs disponibles). ${ALL_IN_OFFER_NAME} crédite ${SMS_INCLUDED} SMS chaque mois, packs en plus si besoin.`,
    },
    {
      q: COMMISSION_QUESTION,
      a: `${COMMISSION_FREE} Avec ${ALL_IN_OFFER_NAME} : ${COMMISSION_DISPLAY.paidPlansRate} de commission. Les frais Stripe restent distincts.`,
    },
  ]
}
