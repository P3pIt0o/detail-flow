import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import {
  buildLibraryCaption,
  buildLibraryHashtags,
  defaultLayout,
  fillTemplate,
  formatDuration,
  matchCategory,
  pickTitle,
} from "@/lib/flow/social/library"
import { hasEmoji, stripEmoji } from "@/lib/flow/social/emoji"

/** L134 — bibliothèque de publications : catégorie, variables, hashtags, rotation, emoji. */

const pack = getFlowSocialPack()
const lib = pack.library
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const json = JSON.parse(read("lib/flow/packs/detailing/bibliotheque-publications.json"))

describe("L134 — bibliothèque copiée dans le pack", () => {
  it("copie identique au fichier de la fiche", () => {
    expect(json).toEqual(JSON.parse(read("docs/lots/L134-medias/bibliotheque-publications.json")))
  })

  it("le pack expose titres, légendes et correspondance de chaque catégorie", () => {
    for (const cat of lib.categoryOrder) {
      expect(lib.titles[cat]?.length, cat).toBeGreaterThan(0)
      expect(lib.captions[cat], cat).toBeTruthy()
      expect(lib.categoryWords[cat]?.length, cat).toBeGreaterThan(0)
    }
    expect(lib.defaultCategory).toBe("exterieur")
    expect(new Set(lib.categoryOrder)).toEqual(new Set(Object.keys(json.correspondance_prestations)))
  })
})

describe("L134 — catégorie depuis la prestation", () => {
  it("chaque mot de la correspondance donne sa catégorie", () => {
    for (const [cat, words] of Object.entries(json.correspondance_prestations as Record<string, string[]>)) {
      for (const w of words) expect(matchCategory(lib, `Forfait ${w}`), `${w} → ${cat}`).toBe(cat)
    }
  })

  it("prestation inconnue, vide ou absente → catégorie par défaut", () => {
    expect(matchCategory(lib, "Formule A")).toBe("exterieur")
    expect(matchCategory(lib, "")).toBe("exterieur")
    expect(matchCategory(lib, null)).toBe("exterieur")
  })

  it("ordre de priorité : la plus précise d'abord", () => {
    expect(matchCategory(lib, "Lavage intérieur")).toBe("interieur")
    expect(matchCategory(lib, "Polissage + protection céramique")).toBe("ceramique")
    expect(matchCategory(lib, "Nettoyage cuir et sièges")).toBe("cuir")
    expect(matchCategory(lib, "Lavage jantes")).toBe("jantes")
    expect(matchCategory(lib, "Préparation polissage")).toBe("polissage")
  })

  it("mot entier, sans accents ; début de mot pour les mots de 4 lettres et plus", () => {
    expect(matchCategory(lib, "SIÈGES ET MOQUETTES")).toBe("interieur")
    expect(matchCategory(lib, "Pack Pro")).toBe("pro")
    expect(matchCategory(lib, "Produit offert")).toBe("exterieur") // « pro » n'est pas un début de mot accepté (3 lettres)
    expect(matchCategory(lib, "Microcuir")).toBe("exterieur") // pas en milieu de mot
  })
})

describe("L134 — variables des modèles", () => {
  const v = (o: Record<string, string | null>) => o

  it("variable inconnue : phrase retirée, jamais d'accolade, paragraphe vide retiré", () => {
    const out = fillTemplate(lib.captions.polissage, v({ titre: "Retrouver le reflet.", vehicule: null, ville: null, duree: null }))
    expect(out).not.toMatch(/[{}]/)
    expect(out).toBe("Retrouver le reflet.\n\nCorrection en plusieurs passes pour retrouver la profondeur de la peinture, sans la repeindre.")
  })

  it("toutes les catégories, aucune donnée : aucune accolade, aucun paragraphe vide", () => {
    for (const cat of lib.categoryOrder) {
      const out = fillTemplate(lib.captions[cat], {})
      expect(out, cat).not.toMatch(/[{}]/)
      expect(out, cat).not.toMatch(/\n{3,}/)
      expect(out.trim(), cat).toBe(out)
    }
  })

  it("données présentes : remplies (aperçu validé)", () => {
    const out = fillTemplate(
      lib.captions.polissage,
      v({ titre: "Retrouver le reflet.", vehicule: "Peugeot 3008", ville: "Annecy", duree: "4 h 30" }),
    )
    expect(out).toBe(
      "Retrouver le reflet.\n\nSur ce Peugeot 3008, la lumière révélait micro-rayures et voile terne. Correction en plusieurs passes pour retrouver la profondeur de la peinture, sans la repeindre.\n\n4 h 30 de travail.\n\nAnnecy",
    )
  })

  it("variable au milieu d'une phrase : seule cette phrase disparaît", () => {
    const out = fillTemplate(lib.captions.interieur, v({ titre: "T.", vehicule: "Clio", ville: "Lyon" }))
    expect(out).not.toContain("remise à zéro")
    expect(out).toContain("Aspiration complète")
    expect(out).toContain("Lyon")
  })

  it("durée formatée", () => {
    expect(formatDuration(45)).toBe("45 min")
    expect(formatDuration(60)).toBe("1 h")
    expect(formatDuration(270)).toBe("4 h 30")
    expect(formatDuration(125)).toBe("2 h 05")
    expect(formatDuration(0)).toBeNull()
    expect(formatDuration(null)).toBeNull()
    expect(formatDuration(-5)).toBeNull()
  })
})

describe("L134 — hashtags", () => {
  it("6 au maximum, ville gardée, aucun doublon (aperçu validé)", () => {
    const tags = buildLibraryHashtags(lib, "polissage", { model: "3008", brand: "Peugeot", city: "Annecy" })
    expect(tags).toEqual(["peugeot3008", "polissage", "correctionpeinture", "detailingannecy", "detailing", "nettoyageauto"])
  })

  it("modèle sans lettre (« 3008 ») : marque + modèle, jamais un hashtag fait de chiffres (revue)", () => {
    expect(buildLibraryHashtags(lib, "cuir", { model: "3008", brand: "Peugeot", city: null })[0]).toBe("peugeot3008")
    expect(buildLibraryHashtags(lib, "cuir", { model: "A3", brand: "Audi", city: null })[0]).toBe("a3")
  })

  it("ville gardée même quand la liste est pleine ; aucun doublon", () => {
    for (const cat of lib.categoryOrder) {
      const tags = buildLibraryHashtags(lib, cat, { model: "Golf 7 GTI", brand: "VW", city: "Saint-Étienne" })
      expect(tags.length, cat).toBeLessThanOrEqual(6)
      expect(tags.length, cat).toBeGreaterThanOrEqual(3)
      expect(tags, cat).toContain("detailingsaintetienne")
      expect(new Set(tags).size, cat).toBe(tags.length)
      expect(tags[0], cat).toBe("golf7gti")
    }
  })

  it("sans ville ni modèle : pas de mot-clé vide", () => {
    const tags = buildLibraryHashtags(lib, "jantes", { model: null, brand: null, city: null })
    expect(tags).toEqual(["jantes", "detailing", "nettoyageauto"])
  })

  it("modèle absent : la marque le remplace", () => {
    expect(buildLibraryHashtags(lib, "cuir", { model: null, brand: "Audi", city: null })[0]).toBe("audi")
  })
})

describe("L134 — rotation des titres", () => {
  const titles = ["A.", "B.", "C."]
  const cap = (t: string) => `${t}\n\nTexte.`

  it("premier titre non utilisé parmi les 5 dernières publications", () => {
    expect(pickTitle(titles, [])).toBe("A.")
    expect(pickTitle(titles, [cap("A.")])).toBe("B.")
    expect(pickTitle(titles, [cap("B."), cap("A.")])).toBe("C.")
  })

  it("tous utilisés : le moins récemment utilisé, jamais le dernier", () => {
    expect(pickTitle(titles, [cap("C."), cap("A."), cap("B.")])).toBe("B.")
    expect(pickTitle(titles, [cap("A."), cap("B."), cap("C."), cap("A.")])).toBe("C.")
  })

  it("au-delà des 5 dernières : oublié", () => {
    const recent = [cap("X1"), cap("X2"), cap("X3"), cap("X4"), cap("X5"), cap("A.")]
    expect(pickTitle(titles, recent)).toBe("A.")
  })

  it("10 publications de suite : jamais deux fois le même titre", () => {
    const history: string[] = []
    let prev = ""
    for (let i = 0; i < 10; i++) {
      const r = buildLibraryCaption(lib, { serviceName: "Polissage complet", city: "Annecy", recentCaptions: history })
      const title = r.caption.split("\n")[0]
      expect(title).not.toBe(prev)
      expect(lib.titles.polissage).toContain(title)
      prev = title
      history.unshift(r.caption)
    }
  })
})

describe("L134 — légende complète", () => {
  it("atelier premium : titre, texte, lieu, hashtags ; catégorie et format par défaut", () => {
    const r = buildLibraryCaption(lib, {
      serviceName: "Polissage complet",
      city: "Annecy",
      subject: "Peugeot 3008",
      model: "3008",
      brand: "Peugeot",
      durationMin: 270,
      recentCaptions: [],
    })
    expect(r.category).toBe("polissage")
    expect(r.layout).toBe("side-by-side")
    expect(r.caption).toBe(
      "Retrouver le reflet.\n\nSur ce Peugeot 3008, la lumière révélait micro-rayures et voile terne. Correction en plusieurs passes pour retrouver la profondeur de la peinture, sans la repeindre.\n\n4 h 30 de travail.\n\nAnnecy\n\n#peugeot3008 #polissage #correctionpeinture #detailingannecy #detailing #nettoyageauto",
    )
  })

  it("format par défaut selon la catégorie", () => {
    for (const c of ["jantes", "cuir", "polissage", "odeurs-poils"]) expect(defaultLayout(lib, c)).toBe("side-by-side")
    for (const c of ["interieur", "exterieur", "ceramique", "pro", "entretien"]) expect(defaultLayout(lib, c)).toBe("swipe")
  })

  it("aucune légende produite ne contient d'emoji ni d'accolade (toutes catégories, avec et sans données)", () => {
    for (const cat of lib.categoryOrder) {
      const word = lib.categoryWords[cat][0]
      for (const data of [{}, { city: "Nîmes", subject: "Tesla Model 3", model: "Model 3", durationMin: 90 }]) {
        const r = buildLibraryCaption(lib, { serviceName: word, recentCaptions: [], ...data })
        expect(r.category).toBe(cat)
        expect(hasEmoji(r.caption), cat).toBe(false)
        expect(r.caption, cat).not.toMatch(/[{}]/)
        const tags = r.caption.split("\n").pop()!.split(" ")
        expect(tags.every((t) => t.startsWith("#")), cat).toBe(true)
        expect(tags.length, cat).toBeLessThanOrEqual(6)
      }
    }
  })

  it("données saisies avec emoji : retirés", () => {
    const r = buildLibraryCaption(lib, { serviceName: "Cuir", city: "Lyon 🔥", subject: "Mini ✨", recentCaptions: [] })
    expect(hasEmoji(r.caption)).toBe(false)
  })
})

describe("L134 — retrait des emoji", () => {
  it("pictogrammes, drapeaux, teintes, liaisons, sélecteurs, touches retirés ; espaces nettoyés", () => {
    const raw = "✨ Super résultat 🔥🚀 !\n💎 Brillance 👌🏽 garantie 👨‍👩‍👧 🇫🇷 ❤️ 1️⃣\nFin  "
    const out = stripEmoji(raw)
    expect(hasEmoji(out)).toBe(false)
    expect(out).toBe("Super résultat !\nBrillance garantie 1\nFin")
  })

  it("texte sans emoji : inchangé (accents, ponctuation, retours à la ligne)", () => {
    const t = "Retrouver le reflet.\n\nSur ce modèle : 4 h 30 de travail, à Saint-Étienne.\n\n#polissage"
    expect(stripEmoji(t)).toBe(t)
  })

  it("©, ® et ™ (marques déposées) gardés, même à côté d'un emoji (revue)", () => {
    expect(stripEmoji("Gtechniq® et Ceramic Pro™ © Atelier")).toBe("Gtechniq® et Ceramic Pro™ © Atelier")
    expect(stripEmoji("Gtechniq® ✨")).toBe("Gtechniq®")
  })
})

describe("L134 — vocabulaire", () => {
  it("aucun mot métier dans les nouveaux fichiers de lib/flow/social", () => {
    for (const f of ["lib/flow/social/library.ts", "lib/flow/social/emoji.ts", "lib/flow/social/render.ts"]) {
      expect(read(f), f).not.toMatch(/voiture|v[ée]hicule|detailing|detailer|jante|lavage|carrosserie|toilett|DetailFlow|GroomFlow/i)
    }
  })
})
