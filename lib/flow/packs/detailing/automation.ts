import type { FlowAutomationPack } from "@/lib/flow/automation/pack"

/**
 * Pack métier « detailing » des automatisations Flow (L130).
 *  - relances : céramique 6 mois, nettoyage complet 3 mois, le reste jamais
 *    (modifiable par prestation dans les réglages) ;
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

export const detailingAutomationPack: FlowAutomationPack = {
  id: "detailing",
  followupChoices: [1, 2, 3, 4, 6, 9, 12],
  defaultFollowupMonths(serviceName: string): number | null {
    const n = normalize(serviceName)
    if (/cerami/.test(n)) return 6
    if (/nettoyage\s+complet/.test(n)) return 3
    return null
  },
  seasons: [
    { key: "after_winter", label: "après l'hiver", from: "03-01", to: "04-30" },
    { key: "after_pollen", label: "après le pollen", from: "06-01", to: "07-15" },
  ],
  weather: { rainMmPerHour: 4, frostMaxC: 0 },
}
