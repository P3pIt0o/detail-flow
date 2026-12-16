import { describe, expect, it } from "vitest"
import { TOOLS } from "@/lib/formation/content"
import { FOR_YOU, KITS, LEGAL_NOTE, getKit, kitProblems, renderText, type Kit } from "@/lib/formation/kits/content"
import { renderKitPdf, type KitProfile } from "@/lib/formation/kits/pdf"

const textOf = (k: Kit, p: KitProfile | null = null) =>
  renderText(JSON.stringify([k.titre, k.resume, k.blocks]), p)

const PROFIL: KitProfile = {
  logo: null,
  fields: { prenom: "Léa", nom: "Léa Martin", entreprise: "Éclat Auto", siren: "912345678", telephone: "0600000000" },
  formules: [{ nom: "Essentiel", contenu: "Lavage", prix: "50,00 €" }],
}

describe("L178 — catalogue", () => {
  it("14 kits, dans l'ordre de priorité", () => {
    expect(KITS.map((k) => k.ordre)).toEqual([9, 8, 4, 3, 2, 1, 7, 17, 12, 13, 10, 11, 5, 19])
    expect(new Set(KITS.map((k) => k.id)).size).toBe(14)
    for (const k of KITS) expect(k.blocks.length, k.id).toBeGreaterThan(2)
    expect(getKit("inconnu")).toBeNull()
    expect(getKit("__proto__")).toBeNull()
  })
  it("chaque document juridique a son lien officiel", () => {
    expect(KITS.filter((k) => k.juridique).map((k) => k.ordre)).toEqual([9, 8, 4, 3, 2, 1, 17, 19])
    for (const k of KITS) expect(kitProblems(k), k.id).toEqual([])
  })
  it("un document juridique sans lien officiel est refusé", () => {
    const faux = { ...KITS[0], blocks: [{ type: "p" as const, text: "Voir https://exemple.fr/loi" }] }
    expect(kitProblems(faux)).toHaveLength(1)
  })
  it("mention « modèle à adapter » datée", () => {
    expect(LEGAL_NOTE).toMatch(/^Modèle à adapter\. Ne remplace pas un conseil juridique\. Vérifié le \d{2}\/\d{2}\/\d{4}$/)
  })
  it("facture : mentions obligatoires", () => {
    const t = textOf(getKit("facture")!)
    for (const m of [/num[ée]ro/i, /date de la prestation/i, /SIREN/, /EI/, /adresse/i, /prix unitaire/i, /293 B/, /40 €/, /L441-10/, /assurance/i, /échéance/i]) {
      expect(t).toMatch(m)
    }
  })
  it("facture, CGV, contrat : nom et « EI » seulement pour une entreprise individuelle", () => {
    const forme = (f?: string): KitProfile => ({ ...PROFIL, fields: { ...PROFIL.fields, proprietaire: "Léa Martin", ...(f ? { forme: f } : {}) } })
    for (const id of ["facture", "cgv-annulation", "contrat-pro", "abonnement"]) {
      const t = (p: KitProfile) => textOf(getKit(id)!, p)
      expect(t(forme("Entrepreneur individuel (EI)")), id).toContain("Éclat Auto - Léa Martin EI - Forme juridique")
      expect(t(forme("SAS")), id).toContain("Éclat Auto - Forme juridique : SAS")
      expect(t(forme()), id).toContain("Éclat Auto - ______________ - Forme juridique")
      expect(t(forme("SAS")), id).not.toContain("[EI si")
    }
    expect(textOf(getKit("facture")!)).toContain("Escompte pour paiement anticipé : ______________")
  })
  it("facture : pénalités et 40 € réservés au client professionnel", () => {
    expect(textOf(getKit("facture")!)).toContain("Client professionnel uniquement : En cas de retard de paiement")
  })
  it("documents remis au client : titre du document, pas celui de la formation", () => {
    expect(Object.fromEntries(KITS.flatMap((k) => (k.document ? [[k.id, k.document]] : [])))).toEqual({
      "etat-des-lieux": "État des lieux du véhicule",
      "cgv-annulation": "Conditions de vente",
      facture: "Facture",
      "contrat-pro": "Contrat de prestation",
      abonnement: "Abonnement d'entretien",
    })
  })
  it("abonnement : SIREN du prestataire et ligne pour le client", () => {
    const t = textOf(getKit("abonnement")!, PROFIL)
    expect(t).toContain("SIREN 912345678")
    expect(t).toContain("Client (nom, adresse) :")
  })
  it("conditions de vente : signées avant la page d'annulation", () => {
    const t = textOf(getKit("cgv-annulation")!)
    const signature = t.indexOf("Conditions de vente lues et approuvées")
    expect(signature).toBeGreaterThan(t.indexOf("Clients professionnels"))
    expect(signature).toBeLessThan(t.indexOf("Politique d'annulation"))
    expect(t).not.toContain("(page à remettre au client)")
  })
  it("contrat pro : le relevé mensuel ne se présente pas comme une facture", () => {
    const t = textOf(getKit("contrat-pro")!)
    expect(t).toContain("Relevé mensuel des interventions (à joindre à la facture)")
    expect(t).not.toMatch(/Facture récapitulative du mois|Total à payer/)
  })
  it("abonnement : 7 jours sans paiement à domicile", () => {
    expect(textOf(getKit("abonnement")!)).toMatch(/aucun paiement ne peut être demandé ni accepté pendant 7 jours/)
  })
  it("documents remis au client : les consignes au detailer sont à part, et le disent", () => {
    expect(FOR_YOU).toBe("Pour toi (à ne pas remettre au client)")
    for (const id of ["etat-des-lieux", "cgv-annulation", "contrat-pro", "facture", "abonnement"]) {
      const { blocks } = getKit(id)!
      const i = blocks.findIndex((b) => b.type === "h2" && b.text === FOR_YOU)
      expect(i, id).toBeGreaterThan(0)
      const client = JSON.stringify(blocks.slice(0, i))
      expect(client, id).not.toMatch(/c'est à toi|Sur ton téléphone|Adhère|Ce qu'il te reste|Tes formules|Mise en demeure|Sources officielles|écris :/i)
    }
  })
  it("documents remis au client : une ligne vide à remplir, aucun champ entre crochets sauf [TON PRIX]", () => {
    for (const k of KITS.filter((k) => k.document)) {
      const i = k.blocks.findIndex((b) => b.type === "h2" && b.text === FOR_YOU)
      const client = renderText(JSON.stringify(k.blocks.slice(0, i)), null)
      expect(client.match(/\[(TON|TES|DURÉE)[^\]]*\]/g)?.filter((c) => c !== "[TON PRIX]") ?? [], k.id).toEqual([])
    }
  })
  it("conditions de vente : acompte, annulation, rétractation, médiateur, 7 jours", () => {
    const t = textOf(getKit("cgv-annulation")!)
    for (const m of [/acompte/i, /annulation/i, /non honoré/i, /rétractation/i, /14 jours/, /médiateur/i, /7 jours/, /hors établissement/i]) {
      expect(t).toMatch(m)
    }
  })
  it("état des lieux : photos, signature, objets trouvés", () => {
    const t = textOf(getKit("etat-des-lieux")!)
    for (const m of [/photo/i, /signature/i, /objets trouvés/i]) expect(t).toMatch(m)
  })
  it("aucun emoji, aucune mention d'IA, aucun revenu promis, aucun montant inventé", () => {
    for (const k of KITS) {
      const t = textOf(k)
      expect(t, k.id).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(t, k.id).not.toMatch(/\b(claude|chatgpt|openai|intelligence artificielle)\b/i)
      expect(t, k.id).not.toMatch(/\bIA\b/)
      expect(t, k.id).not.toMatch(/gagne[zr]? .{0,20}(€|euros)|revenu garanti/i)
    }
    expect(textOf(getKit("grille-prix")!)).toContain("[TON PRIX]")
  })
  it("champs inconnus : ligne vide ; connus : remplis", () => {
    expect(renderText("SIREN : {{siren}}", null)).toMatch(/^SIREN : _{8,}$/)
    expect(renderText("SIREN : {{siren}}", PROFIL)).toBe("SIREN : 912345678")
    expect(renderText("{{inconnu}} {{__proto__}}", PROFIL)).toMatch(/^_+ _+$/)
    expect(renderText("[Prénom Nom], [entreprise], [ville]. Bonjour [Prénom]", PROFIL)).toBe("Léa Martin, Éclat Auto, [ville]. Bonjour [Prénom]")
  })
  it("le modèle « Bientôt » des conditions de vente a disparu des outils", () => {
    expect(TOOLS.some((t) => t.id === "cgv")).toBe(false)
  })
})

describe("L178 — PDF", () => {
  it.each(KITS.map((k) => [k.id, k] as const))("%s : vierge et pré-rempli", async (_id, kit) => {
    for (const profile of [null, PROFIL, { logo: null, fields: {}, formules: [] }]) {
      const pdf = await renderKitPdf(kit, profile)
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    }
  })
  it("un logo illisible ne bloque pas le document", async () => {
    const pdf = await renderKitPdf(KITS[0], { ...PROFIL, logo: "data:image/png;base64,AAAA" })
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
  })
})

describe("L178 — sitemap", () => {
  it("les pages de la formation sont dans le sitemap de la vitrine", async () => {
    const { default: sitemap } = await import("@/app/marketing/sitemap")
    expect((await sitemap()).map((e) => e.url)).toContain("https://www.detailflow.fr/formation")
  })
})
