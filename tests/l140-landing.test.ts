import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Hero } from "@/components/marketing/v4/hero"
import { FLOW_L137_EN_LIGNE, FlowSection } from "@/components/marketing/v4/flow-section"

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'")
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")

describe("L140 — haut de page", () => {
  const out = html(createElement(Hero))
  const h1 = out.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ""

  it("titre et sous-titre dans le h1", () => {
    expect(text(h1)).toContain("La première plateforme de France avec votre assistant personnel.")
    expect(text(h1)).toContain("Flow s'occupe de tout.")
  })

  it("un seul bouton : l'essai de Flow", () => {
    expect(out.match(/href="\/demarrer[^"]*"/g)).toEqual(['href="/demarrer?plan=PRO"'])
    expect(out).toContain("Essayer Flow 30 jours gratuitement")
    expect(out).not.toMatch(/Voir la plateforme|href="#reservation"|Créer mon espace/)
  })

  it("anciens textes retirés", () => {
    expect(out).not.toMatch(/Gérez votre activité|Développez votre detailing|réunis dans une seule plateforme/)
    expect(out).not.toContain("avec son propre assistant")
  })
})

describe("L140 — section Flow", () => {
  const today = html(createElement(FlowSection))
  const withL137 = html(createElement(FlowSection, { l137: true }))
  const PROSPECT_NOW = "Flow trouve les garages, concessions et loueurs autour de vous et prépare le message à envoyer."
  const PROSPECT_L137 = "Flow trouve les garages, concessions et loueurs autour de vous, et les contacte pour vous."
  const RAIN_NOW = "Pour vos rendez-vous chez le client, Flow vous prévient et prépare le message pour les décaler."
  const RAIN_L137 = "Pour vos rendez-vous chez le client, Flow a déjà prévenu vos clients et leur propose un autre créneau."

  it.each([
    "Flow s'occupe de tout",
    "Vous ne trouvez pas de clients ?",
    "Vous perdez du temps à relancer, vous êtes perdu dans vos prospects ?",
    "Flow prépare vos relances clients et vous signale les prospects à relancer. Vous voyez tout au même endroit.",
    "Il pleut demain ?",
    "Pas le temps de publier sur vos réseaux ?",
    "Flow prépare la publication et rédige la description à votre place.",
    "Vous faites ce que vous aimez. Flow fait le reste.",
    "Essayer Flow 30 jours gratuitement",
    "Aperçu illustratif",
  ])("texte exact : %s", (t) => {
    expect(today).toContain(t)
    expect(withL137).toContain(t)
  })

  it("L137 absent de main : version du jour, sans promesse de contact ni de nouveau créneau", () => {
    expect(FLOW_L137_EN_LIGNE).toBe(false)
    expect(today).toContain(PROSPECT_NOW)
    expect(today).toContain(RAIN_NOW)
    expect(today).not.toMatch(/contacte pour vous|autre créneau/i)
    expect(today).not.toMatch(/relance chaque/i)
  })

  it("L137 en ligne : les textes de la fiche remplacent ceux du jour", () => {
    expect(withL137).toContain(PROSPECT_L137)
    expect(withL137).toContain(RAIN_L137)
    expect(withL137).not.toContain(PROSPECT_NOW)
    expect(withL137).not.toContain(RAIN_NOW)
  })

  it.each([
    "2 prospects à contacter",
    "Flow · relance",
    "Relancer Camille ?",
    "Céramique faite il y a 6 mois. Message avec votre lien de réservation.",
    "Pas cette fois",
    "Envoyer",
    "Relance prête pour Camille",
    "Voici ce que je vous propose aujourd'hui.",
    "Voir",
    "C'est bon ?",
    "Légende",
    "Publier ce soir à 18 h 30",
    "Publier maintenant",
  ])("maquettes, libellé exact : %s", (t) => {
    expect(today).toContain(`>${t}<`)
  })

  it("bloc 4 : créneau du soir en bouton principal, puis « Publier maintenant » à contour", () => {
    const evening = today.match(/<span class="([^"]*)">Publier ce soir à 18 h 30</)
    const now = today.match(/<span class="([^"]*)">Publier maintenant</)
    expect(evening?.[1]).toContain("bg-primary")
    expect(now?.[1]).toContain("border-border")
    expect(now?.[1]).not.toContain("bg-primary")
    expect(evening!.index!).toBeLessThan(now!.index!)
    expect(today).not.toMatch(/>Instagram<|>Description</)
  })

  it("maquettes : aucun libellé absent de l'application", () => {
    expect(today).not.toMatch(/Plus tard|Relance envoyée|Point du jour|>Relances<|>Publier</)
  })

  it("un seul bouton d'essai en fin de section", () => {
    expect(today.match(/<a /g)).toHaveLength(1)
    expect(today).toContain('href="/demarrer?plan=PRO"')
  })

  it("rendu sobre : ni emoji, ni mention d'IA, ni dégradé ou flou", () => {
    expect(today).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(text(today)).not.toMatch(/\bIA\b|intelligence artificielle|GPT|Claude/)
    expect(today).not.toMatch(/gradient|blur/)
  })

  it("accessibilité : section nommée, h2 puis un h3 par bloc, icônes masquées", () => {
    expect(today).toContain('aria-labelledby="flow-title"')
    expect(today.match(/<h2[^>]*id="flow-title"/g)).toHaveLength(1)
    expect(today.match(/<h2/g)).toHaveLength(1)
    expect(today.match(/<h3/g)).toHaveLength(4)
    for (const svg of today.match(/<svg[^>]*>/g) ?? []) expect(svg).toContain('aria-hidden="true"')
  })
})
