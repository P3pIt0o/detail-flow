import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { StepHeader } from "@/components/booking-v2/step-header"
import { TUNNEL_STEP_LABELS } from "@/lib/booking-link/tunnel"

describe("L108 en-tête du tunnel conforme à l'aperçu validé", () => {
  it("la progression vient en premier : ni badge, ni sous-titre, ni second h1", () => {
    const h = renderToStaticMarkup(createElement(StepHeader, { step: 0, labels: TUNNEL_STEP_LABELS }))
    expect(h).toContain("1. Véhicule")
    expect(h).toContain("Étape 1 sur 3")
    expect(h).not.toContain("ÉTAPE")
    expect(h).not.toMatch(/<h[1-6]/)
  })

  it("étape 2 : le titre « Vos coordonnées » suit la progression, sans h1", () => {
    const h = renderToStaticMarkup(
      createElement(StepHeader, { step: 1, title: "Vos coordonnées", labels: TUNNEL_STEP_LABELS }),
    )
    expect(h).not.toContain("<h1")
    expect(h.indexOf("<h2")).toBeGreaterThan(h.indexOf("3. Date et heure"))
  })
})

/** Exécute le vrai `public/embed.js` sur une page hôte simulée. */
function mountWidget() {
  const listeners: Record<string, () => void> = {}
  const frame = {
    top: 0,
    scrolls: [] as unknown[],
    style: {} as Record<string, string>,
    setAttribute: () => {},
    addEventListener: (type: string, fn: () => void) => {
      listeners[type] = fn
    },
    getBoundingClientRect: () => ({ top: frame.top }),
    scrollIntoView: (opts: unknown) => {
      frame.scrolls.push(opts)
    },
  }
  const container = {
    getAttribute: (name: string) => (name === "data-detailflow-slug" ? "garage-demo" : null),
    setAttribute: () => {},
    appendChild: () => {},
  }
  const document = {
    currentScript: { src: "https://www.detailflow.fr/embed.js" },
    readyState: "complete",
    createElement: () => frame,
    querySelectorAll: () => [container],
  }
  new Function("document", "window", readFileSync("public/embed.js", "utf8"))(document, {
    addEventListener: () => {},
  })
  return { frame, load: () => listeners.load?.() }
}

describe("L108 widget : le site hôte revient au haut du widget à chaque changement de page", () => {
  it("premier chargement : le site hôte ne bouge pas", () => {
    const { frame, load } = mountWidget()
    frame.top = -400
    load()
    expect(frame.scrolls).toHaveLength(0)
  })

  it("page suivante, haut du widget dépassé : défilement jusqu'au haut du widget", () => {
    const { frame, load } = mountWidget()
    load()
    frame.top = -400
    load()
    expect(frame.scrolls).toEqual([{ block: "start" }])
  })

  it("page suivante, haut du widget visible : aucun défilement", () => {
    const { frame, load } = mountWidget()
    load()
    frame.top = 120
    load()
    expect(frame.scrolls).toHaveLength(0)
  })
})
