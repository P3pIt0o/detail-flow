/**
 * FAQ CLEANYZER — contenu (module PUR, importable côté serveur).
 * Réponses STRICTEMENT fondées sur le cahier (tarifs §5-8, déplacement §9).
 * Affichée par `CleanyzerFaq` (faq.tsx) ET balisée en FAQPage sur l'accueil :
 * une seule source, donc balisage = contenu visible.
 *
 * Aucun tarif, horaire ni règle de déplacement n'est écrit en dur : tout est
 * lu dans `content.ts` (barème de Tom) ou dans les prix saisis par le detailer (L184).
 */

import { TRAVEL } from "./content"
import { amount, at, buildClzContent } from "./prices"
import { priceText, type SitePrices } from "@/lib/custom-sites/prices"

export type FaqEntry = { q: string; a: string }

const EXAMPLE_EXTRA_KM = 5

export function buildClzFaq(sitePrices?: SitePrices): FaqEntry[] {
  const content = buildClzContent(sitePrices)
  const eco = content.get("cleanyzer:int-eco-citadine")
  const premium = content.get("cleanyzer:int-premium-citadine")
  const excellence = content.get("cleanyzer:int-excellence-citadine")
  const ecoLabels = content.interieur.find((f) => f.key === "eco")!.labels!
  const canapes = ["canape-2-3", "canape-3-4", "canape-5"].map((k) => content.textile.find((t) => t.key === k)!.priceLabel)
  const km = content.km
  const sofa = (key: string) => at(content.get(`cleanyzer:textile-${key}`))
  const starts = (p: typeof eco, verb: string) => (p.priceCents == null ? "est sur devis" : `${verb} ${at(p)}`)

  // Réponses directes (utile SEO/GEO, cahier §19).
  return [
    {
      q: "Combien coûte un nettoyage intérieur de voiture à Annecy ?",
      a: `La formule Éco ${starts(eco, "démarre")} pour une citadine (${ecoLabels.berline} berline, ${ecoLabels.suv} SUV). La formule Premium ${starts(premium, "débute")} et l'Excellence ${at(excellence, "est sur devis")}. La formule Diamond est entièrement sur mesure.`,
    },
    {
      q: "Intervenez-vous vraiment à domicile ?",
      a: `Oui. CLEANYZER se déplace chez vous à Annecy et alentours, du ${TRAVEL.daysLabel.toLowerCase()}, de ${TRAVEL.hoursLabel}.`,
    },
    {
      q: "Quelle zone est couverte et y a-t-il des frais de déplacement ?",
      a: `${TRAVEL.includedKmOneWay} km à l'aller depuis Choisy, près d'Annecy, sont inclus (soit ${TRAVEL.includedKmRoundTrip} km aller-retour). Au-delà, le déplacement est facturé ${priceText(km)} par kilomètre supplémentaire parcouru. Par exemple, ${EXAMPLE_EXTRA_KM} km de plus à l'aller représentent ${amount((km.priceCents! * EXAMPLE_EXTRA_KM * 2) / 100)} aller-retour.${km.note ? ` ${km.note}` : ""}`,
    },
    {
      q: "Proposez-vous le nettoyage de canapé et de textile ?",
      a: `Oui. Le nettoyage textile comprend aspiration complète, shampoing, désinfection et traitement des odeurs. ${
        canapes.includes("Sur devis")
          ? `Canapé 2/3 places : ${canapes[0]}. Canapé 3/4 places : ${canapes[1]}. Canapé 5 places et plus : ${canapes[2]}.`
          : `Un canapé 2/3 places est ${sofa("canape-2-3")}, un canapé 3/4 places ${sofa("canape-3-4")}, et un canapé 5 places et plus ${sofa("canape-5")}.`
      } Le textile passe par une demande personnalisée.`,
    },
    {
      q: "Comment se passe la réservation d'un nettoyage auto ?",
      a: "Un parcours guidé en quelques étapes : intérieur ou extérieur, type de véhicule, formule, options, adresse, puis date et créneau. Le total se met à jour en direct et le récapitulatif reprend tout avant validation.",
    },
    {
      q: "Qu'est-ce que la formule Diamond ?",
      a: "C'est une prestation entièrement personnalisée selon le véhicule, son état et vos besoins. Son tarif est établi sur mesure : aucune estimation automatique, une demande adaptée est créée.",
    },
  ]
}

export const CLZ_FAQ: FaqEntry[] = buildClzFaq()
