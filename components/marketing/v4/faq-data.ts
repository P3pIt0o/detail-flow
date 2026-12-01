/**
 * FAQ de la landing — réponses vérifiées dans le code (aucune promesse d'une
 * fonctionnalité non livrée). Partagée entre le composant FAQ et le JSON-LD.
 * Montants dérivés de `lib/pricing/plans.ts` (L41 : aucun prix en dur ici).
 */
import { SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"
import {
  ALL_IN_OFFER_NAME,
  COMMISSION_DISPLAY,
  LAUNCH_PRICE_COPY,
  getCommercialPlansAt,
  isLaunchPeriod,
} from "@/lib/pricing/plans"

const SMS_INCLUDED = SMS_MONTHLY_INCLUDED_BY_PLAN.ENTERPRISE ?? 0

/** FAQ à l'instant `at` : les prix de l'offre unique changent à la bascule (L138, lib/pricing/plans.ts). */
export function getLandingFaq(at: Date): { q: string; a: string }[] {
  const offer = getCommercialPlansAt(at, true)[1]
  const MONTHLY_PRICE = offer.price
  const YEARLY_PRICE = offer.yearly!.price
  const LAUNCH_NOTE = isLaunchPeriod(at) ? ` ${LAUNCH_PRICE_COPY.guarantee}. ${LAUNCH_PRICE_COPY.next}.` : ""
  return [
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
  {
    q: "Puis-je utiliser mon propre domaine ?",
    a: `Oui, avec l'offre ${ALL_IN_OFFER_NAME} : vous reliez depuis votre espace un sous-domaine d'un nom que vous possédez déjà, par exemple reservation.monentreprise.fr.`,
  },
  {
    q: "Est-ce utilisable sur mobile ?",
    a: "Oui. DetailFlow est une application web responsive : le site, la réservation et l'administration fonctionnent sur smartphone, et l'espace pro peut être ajouté à l'écran d'accueil.",
  },
  {
    q: "Combien coûte DetailFlow ?",
    a: `Essentiel est gratuit. L'offre ${ALL_IN_OFFER_NAME} coûte ${MONTHLY_PRICE}/mois tout compris, avec 30 jours gratuits.${LAUNCH_NOTE}`,
  },
  {
    q: `Que comprend l'offre à ${MONTHLY_PRICE} ?`,
    a: `Toutes les fonctionnalités disponibles : Flow, votre assistant, réservation et site, domaine personnalisé, agenda et tournée, boutique partenaires, ${SMS_INCLUDED} SMS offerts par mois, paiements en ligne sans commission DetailFlow, devis et factures illimités, prospects et statistiques. Les nouveautés annoncées « arrive bientôt » y seront ajoutées sans supplément.`,
  },
  {
    q: "Puis-je payer à l'année ?",
    a: `Oui : ${YEARLY_PRICE} par an, soit 2 mois offerts. Le paiement mensuel reste proposé par défaut.`,
  },
  {
    q: "Que devient mon abonnement actuel ?",
    a: "Vous gardez votre prix et recevez tout. Vous n'avez rien à faire.",
  },
  {
    q: "Les SMS sont-ils inclus ?",
    a: `Essentiel n'inclut aucun SMS mensuel (packs disponibles). ${ALL_IN_OFFER_NAME} crédite ${SMS_INCLUDED} SMS chaque mois, packs en plus si besoin.`,
  },
  {
    q: "Comment fonctionne la commission DetailFlow ?",
    a: `Vous ne payez une commission DetailFlow que sur l'offre Essentiel, lorsque vous encaissez en ligne : ${COMMISSION_DISPLAY.essentielRate}, plafonnée à ${COMMISSION_DISPLAY.essentielMonthlyCap}/mois. Avec ${ALL_IN_OFFER_NAME} : ${COMMISSION_DISPLAY.paidPlansRate} de commission. Les frais Stripe restent distincts.`,
  },
  ]
}
