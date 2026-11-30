import type { FlowProspectMessageContext as C, FlowProspectsTexts } from "../../pack"

/**
 * L126 — Pack « detailing » : prospection des entreprises locales (catégories,
 * requêtes Google, angles, messages). Vouvoiement, phrases courtes, essai sur un
 * premier véhicule plutôt qu'un contrat. Aucun prix ici : les prix viennent
 * TOUJOURS du catalogue du pro. Les messages sont envoyés À LA MAIN par le pro.
 */

const at = (city: string | null) => (city ? ` à ${city}` : "")
const around = (city: string | null) => (city ? ` autour de ${city}` : " près de chez vous")
const trial = (c: C) =>
  c.service && c.price
    ? `Je vous propose d'essayer sur un premier véhicule, au prix de mon « ${c.service} » (${c.price}).`
    : "Je vous propose d'essayer sur un premier véhicule, sans engagement."

/** Sujet court de l'objet d'e-mail selon l'offre. */
const subjectTopic = (offer: string) =>
  offer.startsWith("Remise en état") ? "Remise en état" : offer.startsWith("Entretien") ? "Entretien" : "Préparation"

/** Prestations « intérieur + extérieur » (préparation complète). */
const FULL = ["preparation", "prepa", "complet", "interieur et exterieur", "interieur/exterieur", "interieur + exterieur", "integral"]

export const detailingProspects: FlowProspectsTexts = {
  cardHint: "Garages, loueurs, concessions… autour de vous. Flow prépare les messages, vous les envoyez.",

  categories: [
    {
      id: "repair_shops",
      label: "Garages indépendants",
      plural: "garages",
      hint: "Préparation avant vente ou restitution",
      query: "garage automobile",
      bonus: true,
      angle: {
        match: FULL,
        why: "Un garage rend des véhicules à ses clients chaque semaine : un véhicule propre fait bonne impression.",
        offer: "Préparation avant vente ou restitution",
        pitch: "préparer vos véhicules avant vente ou restitution, intérieur et extérieur",
        visits: 4,
        perUnit: false,
        needsMobile: false,
        missing: "Ajoutez une prestation « Préparation avant vente » pour démarcher les garages.",
      },
    },
    {
      id: "used_dealers",
      label: "Revendeurs de voitures d'occasion",
      plural: "revendeurs",
      hint: "Préparation avant vente",
      query: "vente voitures d'occasion",
      bonus: true,
      angle: {
        match: FULL,
        why: "Une voiture d'occasion bien préparée se vend plus vite et plus cher.",
        offer: "Préparation avant vente",
        pitch: "préparer vos voitures avant la vente, intérieur et extérieur",
        visits: 4,
        perUnit: false,
        needsMobile: false,
        missing: "Ajoutez une prestation « Préparation avant vente » pour démarcher les revendeurs.",
      },
    },
    {
      id: "rentals",
      label: "Loueurs",
      plural: "loueurs",
      hint: "Remise en état entre deux locations",
      query: "location de voitures",
      bonus: false,
      angle: {
        match: ["remise en etat", ...FULL],
        why: "Entre deux locations, chaque véhicule doit être rendu propre, vite.",
        offer: "Remise en état entre deux locations",
        pitch: "remettre en état vos véhicules entre deux locations",
        visits: 4,
        perUnit: false,
        needsMobile: false,
        missing: "Ajoutez une prestation « Remise en état » pour démarcher les loueurs.",
      },
    },
    {
      id: "dealerships",
      label: "Concessions",
      plural: "concessions",
      hint: "Préparation avant livraison",
      query: "concession automobile",
      bonus: true,
      angle: {
        match: ["livraison", ...FULL],
        why: "Chaque voiture livrée doit être impeccable le jour de la remise des clés.",
        offer: "Préparation avant livraison",
        pitch: "préparer vos véhicules avant leur livraison au client",
        visits: 4,
        perUnit: false,
        needsMobile: false,
        missing: "Ajoutez une prestation « Préparation avant livraison » pour démarcher les concessions.",
      },
    },
    {
      id: "fleets",
      label: "Entreprises avec véhicules de service",
      plural: "entreprises",
      hint: "Entretien mensuel sur place",
      query: "entreprise artisan bâtiment",
      bonus: false,
      angle: {
        match: ["entretien", "exterieur", "lavage", ...FULL, "interieur"],
        why: "Leurs véhicules portent leur image : un passage chaque mois, sur place, sans immobiliser leur activité.",
        offer: "Entretien mensuel sur place",
        pitch: "entretenir vos véhicules de service chaque mois, sur place",
        visits: 1,
        perUnit: true,
        needsMobile: true,
        noMobile: "Proposez-leur de déposer les véhicules à votre atelier.",
        missing: "Ajoutez une prestation « Entretien de véhicule » pour démarcher les entreprises.",
      },
    },
  ],

  bonus: {
    match: ["ceramique", "polissage", "lustrage", "correction"],
    text: (service, price) => `Autre idée : valorisation (« ${service} » ${price}) pour les véhicules haut de gamme.`,
  },

  formula: ({ offer, visits, perUnit, service, price, total }) =>
    perUnit
      ? `${offer} : ${visits} passage par véhicule et par mois, à votre prix « ${service} » (${price}) par véhicule.`
      : `${offer}, ${visits} par mois : ${visits} × votre prix « ${service} » (${price})${total ? ` = ${total} par mois` : ""}.`,

  messages: {
    visit: (c) =>
      // Aperçu validé : « Bonjour, je suis …, à Toulouse. Je prépare les véhicules … Je vous propose d'essayer … Puis-je vous laisser ma carte ? »
      `Bonjour, je suis ${c.business}${at(c.businessCity)}. Pour ${c.prospect}${at(c.city)}, je peux ${c.pitch}. ` +
      `${trial(c)} Puis-je vous laisser ma carte ?`,
    phone: (c) =>
      `Bonjour, ${c.business}${at(c.businessCity)}. Je vous appelle pour ${c.prospect}${at(c.city)} : je peux ${c.pitch}. ` +
      `${trial(c)} Qui puis-je contacter pour en parler ?`,
    // Aperçu validé : « Préparation de vos véhicules à Blagnac ».
    emailSubject: (c) => `${subjectTopic(c.offer)} de vos véhicules${at(c.city)}`,
    emailBody: (c) =>
      `Bonjour,\n\nJe suis ${c.business}${at(c.businessCity)}. Je vous écris pour ${c.prospect}${at(c.city)} : ` +
      `je peux ${c.pitch}.\n\n${trial(c)}\n\nSeriez-vous disponible pour en parler cette semaine ?\n\n` +
      `Bien cordialement,\n${c.business}`,
    linkedin: (c) =>
      `Bonjour, je suis ${c.business}. J'accompagne les entreprises${around(c.city)} : je peux ${c.pitch}. ` +
      `${trial(c)} Seriez-vous ouvert à un échange pour ${c.prospect} ?`,
  },
}
