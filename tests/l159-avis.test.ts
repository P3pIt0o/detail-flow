import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { getClzLiveReviews, pickLiveReviews } from "@/components/custom-sites/cleanyzer/google-proof"
import { GoogleReviewsMarquee } from "@/components/custom-sites/cleanyzer/google-reviews-marquee"

const rev = (i: number, text: string | null = `Super travail ${i}`) => ({ name: `r${i}`, rating: 5, text, authorName: `Client ${i}`, relativePublishTime: "il y a 1 mois" })
const place = (n: number) => ({ rating: 4.9, userRatingCount: 96, googleMapsUri: "https://maps.google.com/?cid=1", reviews: Array.from({ length: n }, (_, i) => rev(i)) })

describe("L159 — bandeau d'avis Google", () => {
  it("API en échec, nulle ou sans avis : bandeau masqué (aucun repli inventé)", async () => {
    expect(await getClzLiveReviews(7, async () => null)).toBeNull()
    expect(await getClzLiveReviews(7, async () => { throw new Error("Google HS") })).toBeNull()
    expect(await getClzLiveReviews(7, async () => place(0))).toBeNull()
    expect(await getClzLiveReviews(undefined, async () => place(3))).toBeNull()
    expect(renderToStaticMarkup(createElement(GoogleReviewsMarquee, { data: null }))).toBe("")
  })

  it("au plus 5 avis réels, sans texte vide", () => {
    const p = pickLiveReviews({ ...place(8), reviews: [rev(1, "  "), rev(2, null), ...place(8).reviews] })
    expect(p?.reviews).toHaveLength(5)
    expect(p?.reviews.every((r) => r.text.length > 0)).toBe(true)
  })

  it("note et nombre d'avis réels, lien vers la fiche", () => {
    const p = pickLiveReviews(place(3))
    expect(p).toMatchObject({ rating: 4.9, reviewCount: 96, url: "https://maps.google.com/?cid=1" })
    const html = renderToStaticMarkup(createElement(GoogleReviewsMarquee, { data: p }))
    expect(html).toContain("4,9")
    expect(html).toContain("Avis Google")
    expect(html).toContain("Super travail 0")
    // La copie de la boucle est masquée aux lecteurs d'écran.
    expect(html.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(3)
  })
})
