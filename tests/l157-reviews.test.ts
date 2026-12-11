import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { PLAN_MATRIX } from "@/lib/licensing/registry"

type Review = { id: number; companyId: number; authorName: string; rating: number; text: string; visible: boolean }
type Row = {
  summary: string | null
  points: unknown
  fingerprint: string | null
  reviewCount: number
  hidden: boolean
  generatedAt: string | null
  attemptDay: string | null
  attempts: number
}

const state = vi.hoisted(() => ({
  reviews: [] as Review[],
  summaries: new Map<number, Row>(),
  tableMissing: false,
  source: "manual",
  session: 2,
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/server", () => ({ after: () => {} }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: state.session } }) }))
vi.mock("@/lib/reviews/config", () => ({ getReviewsSourceConfig: async () => ({ source: state.source }) }))
vi.mock("@/lib/reviews/google-places", () => ({}))
vi.mock("@/lib/db/schema", () => ({
  reviews: { id: "id", companyId: "companyId", visible: "visible", authorName: "authorName", rating: "rating", text: "text", createdAt: "createdAt" },
}))
vi.mock("drizzle-orm", () => ({
  eq: (col: string, value: unknown) => [[col, value]],
  and: (...parts: unknown[][]) => parts.flat(),
  asc: () => null,
  desc: () => null,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ text: strings.join("?"), values }),
}))
const blank = (): Row => ({
  summary: null, points: [], fingerprint: null, reviewCount: 0, hidden: false, generatedAt: null, attemptDay: null, attempts: 0,
})
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (filters: Array<[keyof Review, unknown]>) => {
          const found = () => state.reviews.filter((r) => filters.every(([c, v]) => r[c] === v))
          return { orderBy: async () => found(), limit: async () => found() }
        },
      }),
    }),
    update: () => ({
      set: (values: Partial<Review>) => ({
        where: async (filters: Array<[keyof Review, unknown]>) => {
          state.reviews = state.reviews.map((r) => (filters.every(([c, v]) => r[c] === v) ? { ...r, ...values } : r))
        },
      }),
    }),
    delete: () => ({
      where: async (filters: Array<[keyof Review, unknown]>) => {
        state.reviews = state.reviews.filter((r) => !filters.every(([c, v]) => r[c] === v))
      },
    }),
    execute: async ({ text, values }: { text: string; values: unknown[] }) => {
      if (state.tableMissing) throw new Error("relation does not exist")
      const companyId = values[0] as number
      const current = state.summaries.get(companyId) ?? blank()
      if (text.includes("SELECT")) {
        const row = state.summaries.get(companyId)
        return { rows: row ? [row] : [] }
      }
      // Effacement du résumé stocké : le quota du jour n'est pas touché.
      if (text.trim().startsWith("UPDATE")) {
        if (state.summaries.has(companyId)) state.summaries.set(companyId, { ...current, summary: null, points: [], fingerprint: null })
        return { rows: [] }
      }
      // Réservation atomique de l'appel du jour : (entreprise, jour), une seule fois.
      if (text.includes("attempts")) {
        const day = values[1] as string
        if (state.summaries.has(companyId) && current.attemptDay === day && current.attempts >= (values.at(-1) as number)) {
          return { rows: [] }
        }
        state.summaries.set(companyId, { ...current, attemptDay: day, attempts: current.attemptDay === day ? current.attempts + 1 : 1 })
        return { rows: [{ companyId }] }
      }
      if (text.includes('("companyId", hidden')) state.summaries.set(companyId, { ...current, hidden: values[1] as boolean })
      else {
        const [, summary, points, fingerprint, reviewCount] = values as [number, string, string, string, number]
        state.summaries.set(companyId, { ...current, summary, points: JSON.parse(points), fingerprint, reviewCount, generatedAt: new Date().toISOString() })
      }
      return { rows: [] }
    },
  },
}))

import { loadPublicReviews, refreshReviewSummary } from "@/lib/booking-link/review-summary.server"
import { buildSummaryPrompt, validateSummary } from "@/lib/booking-link/review-summary"
import {
  deleteReview,
  setReviewSummaryVisible,
  toggleReviewVisibility,
  updateReview,
} from "@/app/admin/(dashboard)/parametres/review-actions"

const review = (id: number, companyId: number, over: Partial<Review> = {}): Review => ({
  id,
  companyId,
  authorName: `Auteur${id}`,
  rating: 5,
  text: `Travail soigné ${companyId === 1 ? "chez A" : "chez B"}`,
  visible: true,
  ...over,
})
const five = (companyId: number, from: number) => [0, 1, 2, 3, 4].map((i) => review(from + i, companyId))
const answer = (ids: number[], negative = false) =>
  JSON.stringify({ summary: "Les clients soulignent un travail soigné.", points: [{ label: "Soigné", negative, reviewIds: ids }] })

beforeEach(() => {
  state.reviews = [...five(1, 1), ...five(2, 101)]
  state.summaries.clear()
  state.tableMissing = false
  state.source = "manual"
  state.session = 2
})

describe("L157 avis publics", () => {
  it("note moyenne et nombre des seuls avis visibles ; pas de résumé sans avis commentés suffisants", async () => {
    state.reviews = [review(1, 1), review(2, 1, { rating: 4 }), review(3, 1, { rating: 1, visible: false }), review(4, 2)]
    const data = await loadPublicReviews(1)
    expect(data).toMatchObject({ average: 4.5, count: 2, summary: null, summaryStale: false })
  })
  it("tenant B ne voit pas les avis du tenant A ; rien sans avis ou en source Google", async () => {
    expect(JSON.stringify(await loadPublicReviews(2))).not.toContain("chez A")
    expect(await loadPublicReviews(3)).toBeNull()
    state.source = "google"
    expect(await loadPublicReviews(1)).toBeNull()
  })
})

describe("L157 résumé des avis", () => {
  it("moins de 5 avis visibles : aucun appel", async () => {
    state.reviews = five(1, 1).slice(0, 4)
    const ask = vi.fn()
    await refreshReviewSummary(1, ask)
    expect(ask).not.toHaveBeenCalled()
    expect((await loadPublicReviews(1))?.summary).toBeNull()
  })
  it("5 avis visibles mais moins de 5 commentés : aucun appel", async () => {
    state.reviews[0].text = "  "
    const ask = vi.fn()
    await refreshReviewSummary(1, ask)
    expect(ask).not.toHaveBeenCalled()
  })
  it("résumé publié avec points, pastille négative en jaune et date « mis à jour le »", async () => {
    await refreshReviewSummary(1, async () => answer([1, 2, 2], true))
    const summary = (await loadPublicReviews(1))?.summary
    expect(summary?.points).toEqual([{ label: "Soigné", negative: true, count: 2 }])
    expect(summary?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { createElement } = await import("react")
    const { BookingLinkReviews } = await import("@/components/booking-link/booking-link-reviews")
    const html = renderToStaticMarkup(createElement(BookingLinkReviews, { data: await loadPublicReviews(1) }))
    expect(html).toContain("border-amber-400")
    expect(html).toContain("Soigné · 2")
    expect(html).toMatch(/Résumé automatique des 5 avis clients, mis à jour le \d/)
  })
  it("plus de 40 avis commentés : la mention dit « des 40 derniers avis commentés »", async () => {
    state.reviews = Array.from({ length: 41 }, (_, i) => review(i + 1, 1))
    await refreshReviewSummary(1, async () => answer([1, 2]))
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { createElement } = await import("react")
    const { BookingLinkReviews } = await import("@/components/booking-link/booking-link-reviews")
    const html = renderToStaticMarkup(createElement(BookingLinkReviews, { data: await loadPublicReviews(1) }))
    expect(html).toContain("Résumé automatique des 40 derniers avis commentés")
  })
  it("avis sans commentaire non résumés : « avis commentés », sans « derniers »", async () => {
    state.reviews.push(review(6, 1, { text: "" }))
    await refreshReviewSummary(1, async () => answer([1, 2]))
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { createElement } = await import("react")
    const { BookingLinkReviews } = await import("@/components/booking-link/booking-link-reviews")
    const html = renderToStaticMarkup(createElement(BookingLinkReviews, { data: await loadPublicReviews(1) }))
    expect(html).toContain("Résumé automatique des 5 avis commentés")
  })
  it("avis non modifiés : un seul appel", async () => {
    const ask = vi.fn().mockResolvedValue(answer([1, 2]))
    await refreshReviewSummary(1, ask)
    await refreshReviewSummary(1, ask)
    expect(ask).toHaveBeenCalledTimes(1)
    expect((await loadPublicReviews(1))?.summaryStale).toBe(false)
  })
  it("limite : une seule régénération par jour et par entreprise, même si les avis changent", async () => {
    const ask = vi.fn().mockResolvedValue(answer([1, 2]))
    await refreshReviewSummary(1, ask)
    for (let i = 0; i < 10; i++) {
      state.reviews[0].text = `Version ${i}`
      await refreshReviewSummary(1, ask)
    }
    expect(ask).toHaveBeenCalledTimes(1)
    // Le résumé du jour reste affiché, et la page ne relance rien tant que le créneau est pris.
    const page = await loadPublicReviews(1)
    expect(page?.summary).not.toBeNull()
    expect(page?.summaryStale).toBe(false)
    // Une autre entreprise a son propre créneau.
    await refreshReviewSummary(2, ask)
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it("jour suivant : une nouvelle régénération est permise", async () => {
    const ask = vi.fn().mockResolvedValue(answer([1, 2]))
    await refreshReviewSummary(1, ask)
    state.reviews[0].text = "Modifié"
    expect((await loadPublicReviews(1))?.summaryStale).toBe(false)
    state.summaries.get(1)!.attemptDay = "2000-01-01"
    expect((await loadPublicReviews(1))?.summaryStale).toBe(true)
    await refreshReviewSummary(1, ask)
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it("deux régénérations simultanées : un seul appel", async () => {
    const ask = vi.fn().mockResolvedValue(answer([1, 2]))
    await Promise.all([refreshReviewSummary(1, ask), refreshReviewSummary(1, ask)])
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it("un échec consomme le créneau du jour : pas de boucle d'appels", async () => {
    const ask = vi.fn().mockResolvedValue(null)
    await refreshReviewSummary(1, ask)
    state.reviews[0].text = "Modifié"
    await refreshReviewSummary(1, ask)
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it("avis masqué hors du prompt, auteurs jamais envoyés", async () => {
    state.reviews.push(review(6, 1, { text: "SECRET", visible: false }))
    const ask = vi.fn().mockResolvedValue(answer([1, 2]))
    await refreshReviewSummary(1, ask)
    const sent = ask.mock.calls[0].join(" ")
    expect(sent).not.toContain("SECRET")
    expect(sent).not.toContain("Auteur")
  })
  it("moins de 5 avis commentés restants : le résumé stocké disparaît", async () => {
    await refreshReviewSummary(1, async () => answer([1, 2]))
    state.reviews = state.reviews.map((r) => (r.companyId === 1 && r.id > 3 ? { ...r, visible: false } : r))
    const page = await loadPublicReviews(1)
    expect(page?.summary).toBeNull()
    expect(page?.count).toBe(3)
  })
  it("avis masqué, modifié ou supprimé : le résumé qui pouvait le citer est retiré tout de suite, quota gardé", async () => {
    const edits = {
      masqué: () => toggleReviewVisibility(1, false),
      modifié: () => updateReview({ id: 1, authorName: "Auteur1", rating: 5, text: "Autre texte" }),
      supprimé: () => deleteReview(1),
    }
    for (const [name, edit] of Object.entries(edits)) {
      state.reviews = [...five(1, 1), review(6, 1)]
      state.summaries.clear()
      state.session = 1
      const ask = vi.fn().mockResolvedValue(answer([1, 2]))
      await refreshReviewSummary(1, ask)
      expect((await edit()).ok, name).toBe(true)
      const page = await loadPublicReviews(1)
      expect(page?.summary, name).toBeNull()
      expect(page?.summaryStale, name).toBe(false)
      await refreshReviewSummary(1, ask)
      expect(ask, name).toHaveBeenCalledTimes(1)
    }
  })
  it("tenant B ne peut pas retirer le résumé du tenant A en visant son avis", async () => {
    await refreshReviewSummary(1, async () => answer([1, 2]))
    state.session = 2
    await toggleReviewVisibility(1, false)
    await deleteReview(1)
    expect((await loadPublicReviews(1))?.summary).not.toBeNull()
  })
  it("avis masqué pendant la rédaction : le résumé n'est pas enregistré", async () => {
    state.reviews.push(review(6, 1))
    state.session = 1
    await refreshReviewSummary(1, async () => {
      await toggleReviewVisibility(1, false)
      return answer([1, 2])
    })
    expect((await loadPublicReviews(1))?.summary).toBeNull()
  })
  it("tenant B ne voit ni les avis ni le résumé du tenant A", async () => {
    await refreshReviewSummary(1, async () => answer([1, 2]))
    const b = await loadPublicReviews(2)
    expect(b?.summary).toBeNull()
    expect(JSON.stringify(b)).not.toContain("chez A")
  })
  it("case décochée : rien publié, rien généré ; le réglage ne touche que l'entreprise de la session", async () => {
    await refreshReviewSummary(1, async () => answer([1, 2]))
    state.session = 2
    expect((await setReviewSummaryVisible(false)).ok).toBe(true)
    expect(state.summaries.get(1)?.hidden).toBe(false)
    expect(state.summaries.get(2)?.hidden).toBe(true)
    const ask = vi.fn()
    await refreshReviewSummary(2, ask)
    expect(ask).not.toHaveBeenCalled()
    state.session = 1
    await setReviewSummaryVisible(false)
    const a = await loadPublicReviews(1)
    expect(a?.summary).toBeNull()
    expect(a?.summaryStale).toBe(false)
  })
  it("sans clé, sans table, en erreur ou en source Google : page sans résumé, sans plantage", async () => {
    await refreshReviewSummary(1, null)
    await refreshReviewSummary(1, async () => {
      throw new Error("réseau")
    })
    state.tableMissing = true
    const ask = vi.fn()
    await refreshReviewSummary(1, ask)
    expect(ask).not.toHaveBeenCalled()
    const page = await loadPublicReviews(1)
    expect(page?.count).toBe(5)
    expect(page?.summaryStale).toBe(false)
    expect((await setReviewSummaryVisible(false)).ok).toBe(false)
    state.source = "google"
    expect(await loadPublicReviews(1)).toBeNull()
  })
  it("les actions d'avis et la page publique planifient la régénération après la réponse", () => {
    const actions = readFileSync("app/admin/(dashboard)/parametres/review-actions.ts", "utf8")
    expect(actions.match(/scheduleSummary\(tenant\.id\)/g)?.length).toBeGreaterThanOrEqual(5)
    expect(actions).toContain("after(() => refreshReviewSummary(companyId))")
    expect(readFileSync("app/r/[slug]/page.tsx", "utf8")).toContain("after(() => refreshReviewSummary(tenant.id))")
  })
  it("40 avis au plus transmis, numérotés localement (réponse courte)", () => {
    const rows = Array.from({ length: 90 }, (_, i) => review(5000 + i, 1))
    const sent = JSON.parse(buildSummaryPrompt(rows).user) as Array<{ id: number }>
    expect(sent.map((r) => r.id)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
  })
  it("point à identifiant inconnu ou cité une seule fois rejeté ; texte douteux rejeté", () => {
    const rows = five(1, 1)
    const valid = (points: unknown, summary = "Travail soigné.") => validateSummary({ summary, points }, rows)
    expect(valid([{ label: "X", reviewIds: [1, 999] }])?.points).toEqual([])
    expect(valid([{ label: "X", reviewIds: [1] }])?.points).toEqual([])
    expect(valid([], "Noté 4,9 par 300 clients.")).toBeNull()
    expect(valid([], "Voir www.exemple.fr")).toBeNull()
    expect(buildSummaryPrompt(rows).user).not.toContain("Auteur")
  })
  it("la migration est additive et idempotente", () => {
    const sql = readFileSync("scripts/l157-review-summary-v2-migration.sql", "utf8")
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS review_summaries")
    expect(sql.replace(/ON DELETE CASCADE/g, "")).not.toMatch(/\b(DROP|RENAME|TRUNCATE|DELETE)\b/i)
    for (const line of sql.split("\n").filter((l) => /^ALTER TABLE/.test(l))) expect(line).toContain("ADD COLUMN IF NOT EXISTS")
  })
})

describe("L157 section « Avis » désactivée", () => {
  // Contrôle sur le source : la page serveur n'est pas rendue en test.
  it("la page ne charge les avis et la galerie que si leur section est activée", () => {
    const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
    expect(page).toContain("content?.reviews.enabled ? loadPublicReviews(tenant.id) : null")
    expect(page).toContain("content?.gallery.enabled ? getPublicGallery()")
  })
})

describe("L157 droits : plan gratuit et plan payant", () => {
  it("la page de réservation est ouverte sur les deux plans, sans autre verrou", () => {
    for (const plan of ["FREE", "PRO"] as const) expect(PLAN_MATRIX[plan].features.online_booking, plan).toBe(true)
    const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
    expect(page.match(/canUseFeature\([^)]*\)/g)).toEqual(['canUseFeature(tenant.id, "online_booking")'])
  })
})

describe("L157 données de démonstration", () => {
  // Seules les réservations portent `isDemoData` : la page publique n'en affiche aucune.
  it("aucun fichier de la page publique ne lit les réservations", () => {
    for (const file of [
      "app/r/[slug]/page.tsx",
      "lib/booking-link/review-summary.server.ts",
      "lib/booking-link/view.ts",
      "lib/public-gallery.ts",
      "components/booking-link/booking-link-home.tsx",
    ]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\bbookings\b/)
    }
  })
})
