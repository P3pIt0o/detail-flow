import type { FlowAutomationPack } from "@/lib/flow/automation/pack"

/**
 * Pack métier « detailing » des automatisations Flow (L130).
 *  - relances : céramique / protection et polissage / rénovation 6 mois, nettoyage
 *    complet ou intérieur 3 mois, lavage / extérieur / premium 1 mois, le reste
 *    jamais (modifiable par prestation dans les réglages) ;
 *  - saisons : après l'hiver (sel compris) du 1er mars au 30 avril, après le
 *    pollen du 1er juin au 15 juillet ;
 *  - météo : pluie forte = 4 mm sur une heure ou plus, gel = 0 °C ou moins.
 */

function normalize(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
}

/** Délais qui existaient avant L136 : évalués en premier (un nom mixte garde le sien). */
const FORMER_DELAYS: Array<[RegExp, number]> = [
  [/cerami/, 6],
  [/nettoyage\s+complet/, 3],
]

/** Délais par défaut : le premier motif qui correspond gagne. */
const DEFAULT_DELAYS: Array<[RegExp, number]> = [
  ...FORMER_DELAYS,
  [/protection/, 6],
  [/poliss|renovation|correction/, 6],
  [/nettoyage\s+interieur/, 3],
  [/lavage|exterieur|premium/, 1],
]

function defaultDelay(serviceName: string): number | null {
  const n = normalize(serviceName)
  return DEFAULT_DELAYS.find(([re]) => re.test(n))?.[1] ?? null
}

export const detailingAutomationPack: FlowAutomationPack = {
  id: "detailing",
  followupChoices: [1, 2, 3, 4, 6, 9, 12],
  defaultFollowupMonths: defaultDelay,
  defaultFollowupNeedsApproval(serviceName: string): boolean {
    const n = normalize(serviceName)
    return defaultDelay(serviceName) !== null && !FORMER_DELAYS.some(([re]) => re.test(n))
  },
  explain: {
    weather:
      "Pluie forte ou gel prévu pour un rendez-vous chez votre client : après votre accord, il reçoit un SMS (ou un e-mail) pour choisir un autre créneau.",
    followups: (autoSend) =>
      `6 mois après une céramique, par exemple, votre client reçoit un SMS (ou un e-mail) avec votre lien de réservation${
        autoSend ? "." : ", après votre accord."
      } En saison, je vous propose aussi une offre pour vos anciens clients : elle ne part qu'avec votre accord.`,
    autoSend:
      "Sur « Oui », vos clients reçoivent la relance par SMS ou e-mail sans que vous ayez à valider. Céramique et nettoyage complet partent ainsi. Les autres délais proposés d'office attendent votre accord tant que vous ne les avez pas confirmés.",
    proposed: "Délai proposé, à confirmer",
    confirm: "Confirmer ce délai",
    see: "Voir le message",
    previewService: "protection céramique",
  },
  seasons: [
    { key: "after_winter", label: "après l'hiver", from: "03-01", to: "04-30" },
    { key: "after_pollen", label: "après le pollen", from: "06-01", to: "07-15" },
  ],
  weather: { rainMmPerHour: 4, frostMaxC: 0 },
}
