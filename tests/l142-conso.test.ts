import { describe, it, expect } from "vitest"
import {
  advisedPureMlPerJob,
  daysLeft,
  gapPct,
  isOverThreshold,
  monthlySavingCents,
  parseDilutionParts,
  productKey,
  realPureMlPerJob,
} from "@/lib/flow/conso"
import { adviceFor, bankDilution, CONSO_TEXTS, findBankEntry, PRODUCT_BANK, savingMessage, stockMessage, type BankEntry } from "@/lib/flow/packs/detailing/conso"

const EMOJI = /\p{Extended_Pictographic}/u
const two = [
  { date: "2026-11-12", ml: 5000 },
  { date: "2026-11-28", ml: 5000 },
]

describe("L142 — seuil de 25 %", () => {
  it("24 % : pas d'alerte ; 25 % pile : pas d'alerte ; 26 % : alerte", () => {
    expect(isOverThreshold(gapPct(124, 100))).toBe(false)
    expect(isOverThreshold(gapPct(125, 100))).toBe(false)
    expect(isOverThreshold(gapPct(126, 100))).toBe(true)
  })
})

describe("L142 — pas de calcul avec trop peu de données", () => {
  it("moins de 2 achats ou moins de 5 prestations : aucun calcul", () => {
    expect(realPureMlPerJob([two[0]], 20)).toBeNull()
    expect(realPureMlPerJob(two, 4)).toBeNull()
    expect(realPureMlPerJob(two, 5)).toBe(1000)
  })
  it("tous les achats sauf le dernier, quel que soit l'ordre", () => {
    expect(realPureMlPerJob([two[1], two[0], { date: "2026-11-20", ml: 1000 }], 10)).toBe(600)
  })
  it("sans dose conseillée : aucune comparaison", () => {
    expect(advisedPureMlPerJob({ doseMl: null, isConcentrate: true, usedParts: 10, advisedParts: null })).toBeNull()
  })
})

describe("L142 — dose conseillée en ml purs", () => {
  it("dilution du fabricant si connue, sinon celle du detailer, sinon prêt à l'emploi", () => {
    expect(advisedPureMlPerJob({ doseMl: 1100, isConcentrate: true, usedParts: 10, advisedParts: null })).toBe(100)
    expect(advisedPureMlPerJob({ doseMl: 600, isConcentrate: true, usedParts: 10, advisedParts: 5 })).toBe(100)
    expect(advisedPureMlPerJob({ doseMl: 100, isConcentrate: false, usedParts: 10, advisedParts: 5 })).toBe(100)
  })
  it("lit 1:10, 1/10 et 10 ; refuse le reste", () => {
    expect([parseDilutionParts("1:10"), parseDilutionParts(" 1 / 20 "), parseDilutionParts("5")]).toEqual([10, 20, 5])
    expect([parseDilutionParts("voir l'étiquette"), parseDilutionParts(null), parseDilutionParts("0")]).toEqual([null, null, null])
  })
})

describe("L142 — économie sur les vrais prix (centimes entiers)", () => {
  it("(réel − conseillé) × prestations × 30/21 × prix / contenance", () => {
    // 20 ml en trop × 21 prestations = 420 ml en 21 jours = 600 ml par mois ; 40 € les 5 L = 480 centimes
    expect(monthlySavingCents({ real: 120, advised: 100, jobsInWindow: 21, priceCents: 4000, containerMl: 5000 })).toBe(480)
    expect(Number.isInteger(monthlySavingCents({ real: 123.4, advised: 100, jobsInWindow: 7, priceCents: 3333, containerMl: 3000 }))).toBe(true)
  })
  it("rien si la consommation est sous la dose ou si la contenance est inconnue", () => {
    expect(monthlySavingCents({ real: 90, advised: 100, jobsInWindow: 21, priceCents: 4000, containerMl: 5000 })).toBe(0)
    expect(monthlySavingCents({ real: 120, advised: 100, jobsInWindow: 21, priceCents: 4000, containerMl: 0 })).toBe(0)
  })
  it("jours restants d'après le rythme des 21 jours", () => {
    expect(daysLeft(8, 12)).toBe(14)
    expect(daysLeft(8, 0)).toBeNull()
    expect(daysLeft(8, 1)).toBeNull() // jamais « 168 jours » sur 1 prestation
    expect(daysLeft(8, 4)).toBeNull()
    expect(daysLeft(8, 5)).not.toBeNull()
  })
  it("même nom = même produit (casse et espaces ignorés)", () => {
    expect(productKey("  Nettoyant   JANTES ")).toBe(productKey("nettoyant jantes"))
  })
})

describe("L142 — banque de produits et textes", () => {
  const withDilution: BankEntry[] = [{ id: "x", nom: "Super Foam (Marque)", conseil_terrain: "Astuce : un cran de dilution en moins.", dilution_fabricant: "1:20" }]

  it("aucune dilution pré-remplie sans dilution_fabricant renseigné", () => {
    expect(PRODUCT_BANK.length).toBeGreaterThan(0)
    expect(findBankEntry("Green Star")).not.toBeNull()
    expect(bankDilution("Green Star")).toBeNull()
    expect(bankDilution("Produit inconnu")).toBeNull()
  })
  it("pré-remplie seulement si le produit est dans la banque ET la dilution renseignée", () => {
    expect(bankDilution("Mon super foam", withDilution)).toEqual({ bankId: "x", dilution: "1:20" })
    expect(bankDilution("Autre", withDilution)).toBeNull()
  })
  it("banque vide : aucune recommandation", () => {
    expect(findBankEntry("Green Star", [])).toBeNull()
    const msg = savingMessage({ name: "Nettoyant", gapPct: 30, euros: 9, advice: adviceFor("Nettoyant", true), bank: null })
    expect(msg).not.toContain(CONSO_TEXTS.formula)
    expect(msg).toContain("9 €")
    expect(msg).toContain("30 %")
  })
  it("conseil neutre de la banque repris sans citer de marque", () => {
    const bank = findBankEntry("Mon super foam", withDilution)
    const msg = savingMessage({ name: "Foam", gapPct: 30, euros: 9, advice: "Conseil.", bank })
    expect(msg).toContain("Plusieurs detailers du terrain utilisent ce conseil : « Astuce : un cran de dilution en moins. »")
    expect(msg).not.toContain("Conseil.") // un seul conseil : la banque remplace le générique
    expect(msg).not.toContain("Super Foam")
  })
  it("conseil de la banque hors sujet (ni dilution ni dose) : le conseil générique reste", () => {
    const bank = { id: "y", nom: "Foam", conseil_terrain: "Des traces apparaissent sur les vitres.", dilution_fabricant: null }
    const msg = savingMessage({ name: "Foam", gapPct: 30, euros: 9, advice: "Conseil.", bank })
    expect(msg).toContain("Conseil.")
    expect(msg).not.toContain("traces")
  })
  it("nom générique : la marque doit aussi correspondre", () => {
    expect(findBankEntry("Prélavage Autosmart")).toBeNull()
    expect(findBankEntry("Prélavage Koch Chemie")?.id).toBe("prelavage-koch-pw")
    expect(findBankEntry("Nettoyant tout usage")).toBeNull()
    expect(findBankEntry("Green Star")).not.toBeNull()
  })
  it("rupture : « une dizaine de jours » plutôt qu'un nombre exact", () => {
    expect(stockMessage({ name: "A", jobs: 8, days: 10 })).toContain("soit une dizaine de jours")
    expect(stockMessage({ name: "A", jobs: 8, days: 15 })).toContain("une quinzaine de jours")
    expect(stockMessage({ name: "A", jobs: 8, days: 4 })).toContain("environ 4 jours")
  })
  it("conseil accusateur « Plusieurs detailers… » jamais repris (pas de reproche)", () => {
    const bank = { ...findBankEntry("Mon super foam", withDilution)!, conseil_terrain: "Plusieurs detailers le diluent bien plus fort que l'étiquette." }
    expect(savingMessage({ name: "Foam", gapPct: 30, euros: 9, advice: "Conseil.", bank })).not.toContain("Plusieurs detailers")
  })
  it("conseil de la banque en forme de reproche (« Mal dilué… ») : jamais repris", () => {
    const bank = { id: "z", nom: "Foam", conseil_terrain: "Mal dilué, il laisse les surfaces grasses.", dilution_fabricant: null }
    const msg = savingMessage({ name: "Foam", gapPct: 30, euros: 9, advice: "Conseil.", bank })
    expect(msg).toContain("Conseil.")
    expect(msg).not.toContain("Mal dilué")
  })
  it("aucun emoji dans les textes", () => {
    const all = [
      ...Object.values(CONSO_TEXTS.advice),
      CONSO_TEXTS.settingSentence,
      savingMessage({ name: "A", gapPct: 40, euros: 5, advice: adviceFor("A", false), bank: PRODUCT_BANK[0] ?? null }),
      stockMessage({ name: "A", jobs: 8, days: 10 }),
      JSON.stringify(PRODUCT_BANK),
    ].join(" ")
    expect(EMOJI.test(all)).toBe(false)
  })
  it("ne dit jamais comment Flow est fabriqué", () => {
    const all = JSON.stringify(CONSO_TEXTS) + stockMessage({ name: "A", jobs: 1, days: 1 })
    expect(all).not.toMatch(/claude|anthropic|intelligence artificielle|\bIA\b|mod[èe]le de langage/i)
  })
})
