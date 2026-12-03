import { readFileSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L134 — rendu des images (vrai `sharp`, étiquettes simulées) et création d'une publication
 * avec la bibliothèque (base et Blob simulés) : formats, rotation, emoji, entreprise B refusée.
 */
vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({ store: {} as Record<string, ReturnType<typeof vi.fn>> }))
vi.mock("@/lib/flow/social/store", () => h.store)
vi.mock("@vercel/blob", () => ({ get: vi.fn(), put: vi.fn() }))

import { mediaPrefix } from "@/lib/flow/social/media-path"
import {
  plannedPaths,
  POST_SIZE,
  renderPostMedia,
  renderSideBySide,
  renderSwipeCover,
  safeBrandColor,
  type LabelRenderer,
  type MediaStore,
} from "@/lib/flow/social/render"
import { createSocialPost, suggestPost } from "@/lib/flow/social/service"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

const photo = (r: number, g: number, b: number, w = 800, hgt = 1000) =>
  sharp({ create: { width: w, height: hgt, channels: 3, background: { r, g, b } } }).jpeg().toBuffer()

/** Étiquette simulée : rectangle blanc opaque de la taille demandée (enregistre les textes). */
function fakeLabels() {
  const texts: Array<{ text: string; color: string | null }> = []
  const draw: LabelRenderer = async ({ text, color, width, height }) => {
    texts.push({ text, color })
    return sharp({ create: { width, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } })
      .png()
      .toBuffer()
  }
  return { texts, draw }
}

async function pixel(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

const LABELS = { before: "AVANT", after: "APRÈS", swipeHint: "Glisse pour voir l'après" }

describe("L134 — rendu des images", () => {
  it("côte à côte : un JPEG 1080×1350, avant à gauche, après à droite, étiquettes AVANT / APRÈS", async () => {
    const { texts, draw } = fakeLabels()
    const out = await renderSideBySide(await photo(220, 20, 20), await photo(20, 20, 220, 1200, 900), {
      before: "AVANT",
      after: "APRÈS",
      color: "#112233",
      drawLabel: draw,
    })
    const meta = await sharp(out).metadata()
    expect(meta).toMatchObject({ format: "jpeg", width: POST_SIZE.width, height: POST_SIZE.height })
    const left = await pixel(out, 270, 900)
    const right = await pixel(out, 810, 900)
    expect(left[0]).toBeGreaterThan(180)
    expect(left[2]).toBeLessThan(80)
    expect(right[2]).toBeGreaterThan(180)
    expect(right[0]).toBeLessThan(80)
    expect(texts).toEqual([
      { text: "AVANT", color: "#112233" },
      { text: "APRÈS", color: "#112233" },
    ])
  })

  it("glisser : 1re image 1080×1350 avec « Glisse pour voir l'après »", async () => {
    const { texts, draw } = fakeLabels()
    const out = await renderSwipeCover(await photo(10, 200, 10), { hint: LABELS.swipeHint, color: null, drawLabel: draw })
    expect(await sharp(out).metadata()).toMatchObject({ format: "jpeg", width: 1080, height: 1350 })
    expect(texts).toEqual([{ text: LABELS.swipeHint, color: null }])
  })

  it("couleur de la marque : seulement #rrggbb valide", () => {
    expect(safeBrandColor("#1A2b3C")).toBe("#1a2b3c")
    for (const v of ["red", "#123", "#12345g", "url(x)", "", null, undefined, 12]) expect(safeBrandColor(v)).toBeNull()
  })

  it("chemin généré : préfixe de l'entreprise, stable pour les mêmes photos", () => {
    const paths = ["flow-social/company-1-a.jpg", "flow-social/company-1-b.jpg"]
    const a = plannedPaths(1, paths, "side-by-side")
    expect(a).toHaveLength(1)
    expect(a[0].startsWith(mediaPrefix(1))).toBe(true)
    expect(plannedPaths(1, paths, "side-by-side")).toEqual(a)
    const s = plannedPaths(1, paths, "swipe")
    expect(s).toHaveLength(2)
    expect(s[0]).not.toBe(a[0])
    expect(s[1]).toBe(paths[1])
    expect(plannedPaths(1, [paths[0]], "swipe")).toEqual([paths[0]])
  })

  it("photo d'une autre entreprise : refusée avant toute lecture", async () => {
    const media: MediaStore = { read: vi.fn(), save: vi.fn() }
    await expect(
      renderPostMedia(1, ["flow-social/company-1-a.jpg", "flow-social/company-2-b.jpg"], "side-by-side", {
        labels: LABELS,
        color: null,
        drawLabel: fakeLabels().draw,
        media,
      }),
    ).rejects.toThrow()
    expect(media.read).not.toHaveBeenCalled()
    expect(media.save).not.toHaveBeenCalled()
  })
})

/* ---------------- création d'une publication ---------------- */

const POLISH_VISIT = { id: 501, serviceName: "Polissage complet", brand: "Peugeot", model: "3008", durationMin: 270 }

function resetStore() {
  for (const k of Object.keys(h.store)) delete h.store[k]
  Object.assign(h.store, {
    getAccount: vi.fn(async (companyId: number) =>
      companyId === 1 ? { id: 1, companyId: 1, providerUserId: "ig", username: "a", tokenCiphertext: "x", expiresAt: null, lastRefreshAt: null, autoPublish: false } : null,
    ),
    getVisitPostDetails: vi.fn(async (companyId: number, id: number) => (companyId === 1 && id === 501 ? POLISH_VISIT : null)),
    getCompletedVisit: vi.fn(async () => null),
    recentPostCaptions: vi.fn(async () => [] as string[]),
    insertPost: vi.fn(async () => 77),
    findActivePostWithMedia: vi.fn(async () => null),
    getPost: vi.fn(async () => null),
  })
}

const ctx = { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: "Annecy", brandColor: "#ff0000" }
const TWO = ["flow-social/company-1-a.jpg", "flow-social/company-1-b.jpg"]
const NOW = new Date("2026-11-29T08:00:00Z")

function mediaDeps() {
  const saved = new Map<string, Buffer>()
  const labels = fakeLabels()
  const media: MediaStore = {
    read: vi.fn(async (p: string) => (p.endsWith("a.jpg") ? photo(200, 0, 0) : photo(0, 0, 200))),
    save: vi.fn(async (p: string, data: Buffer) => {
      saved.set(p, data)
    }),
  }
  return { saved, labels, deps: { media, drawLabel: labels.draw } }
}

beforeEach(() => {
  resetStore()
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l134-assez-long"
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test"
  process.env.META_APP_ID = "app"
  process.env.META_APP_SECRET = "app-secret"
})

describe("L134 — création avec rendu", () => {
  it("côte à côte : une image générée enregistrée sous le préfixe de l'entreprise, couleur de la marque", async () => {
    const { saved, labels, deps } = mediaDeps()
    const r = await createSocialPost(ctx, { mediaPaths: TWO, format: "square", caption: "", when: "evening", bookingId: 501, layout: "side-by-side" }, NOW, deps)
    expect(r).toMatchObject({ ok: true, status: "scheduled" })
    const [path] = [...saved.keys()]
    expect(saved.size).toBe(1)
    expect(path.startsWith(mediaPrefix(1))).toBe(true)
    expect(await sharp(saved.get(path)!).metadata()).toMatchObject({ width: 1080, height: 1350, format: "jpeg" })
    expect(h.store.insertPost).toHaveBeenCalledWith(expect.objectContaining({ companyId: 1, mediaPaths: [path], format: "portrait" }))
    expect(labels.texts.map((t) => t.text)).toEqual(["AVANT", "APRÈS"])
    expect(labels.texts[0].color).toBe("#ff0000")
  })

  it("glisser : 2 images, seule la 1re est modifiée", async () => {
    const { saved, deps } = mediaDeps()
    await createSocialPost({ ...ctx, brandColor: "pas-une-couleur" }, { mediaPaths: TWO, format: "portrait", caption: "Texte", when: "evening", bookingId: null, layout: "swipe" }, NOW, deps)
    const [cover] = [...saved.keys()]
    expect(deps.media.read).toHaveBeenCalledTimes(1)
    expect(deps.media.read).toHaveBeenCalledWith(TWO[0])
    expect(h.store.insertPost).toHaveBeenCalledWith(expect.objectContaining({ mediaPaths: [cover, TWO[1]] }))
  })

  it("format absent : défaut de la catégorie (polissage → côte à côte, inconnu → glisser)", async () => {
    const a = mediaDeps()
    await createSocialPost(ctx, { mediaPaths: TWO, format: "portrait", caption: "", when: "evening", bookingId: 501 }, NOW, a.deps)
    expect((h.store.insertPost.mock.calls[0][0] as { mediaPaths: string[] }).mediaPaths).toHaveLength(1)
    const b = mediaDeps()
    await createSocialPost(ctx, { mediaPaths: ["flow-social/company-1-c.jpg", "flow-social/company-1-d.jpg"], format: "portrait", caption: "", when: "evening", bookingId: null, layout: "zoom" }, NOW, b.deps)
    expect((h.store.insertPost.mock.calls[1][0] as { mediaPaths: string[] }).mediaPaths).toHaveLength(2)
  })

  it("une seule photo : aucune image générée", async () => {
    const { deps } = mediaDeps()
    await createSocialPost(ctx, { mediaPaths: [TWO[0]], format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, deps)
    expect(deps.media.read).not.toHaveBeenCalled()
    expect(h.store.insertPost).toHaveBeenCalledWith(expect.objectContaining({ mediaPaths: [TWO[0]] }))
  })

  it("échec du rendu : publication avec les photos brutes, erreur journalisée sans donnée", async () => {
    const { deps } = mediaDeps()
    deps.media.read = vi.fn(async () => {
      throw new Error("flow-social/company-1-a.jpg introuvable")
    })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const r = await createSocialPost(ctx, { mediaPaths: TWO, format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, deps)
    expect(r.ok).toBe(true)
    expect(h.store.insertPost).toHaveBeenCalledWith(expect.objectContaining({ mediaPaths: TWO }))
    expect(JSON.stringify(spy.mock.calls)).not.toContain("company-1")
    spy.mockRestore()
  })

  it("échec du rendu : le pro est prévenu (layoutFallback) ; rendu réussi : aucun avertissement (revue)", async () => {
    const ko = mediaDeps()
    ko.deps.media.read = vi.fn(async () => {
      throw new Error("x")
    })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const r = await createSocialPost(ctx, { mediaPaths: TWO, format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, ko.deps)
    spy.mockRestore()
    expect(r).toMatchObject({ ok: true, layoutFallback: true })
    const ok = mediaDeps()
    const r2 = await createSocialPost(ctx, { mediaPaths: ["flow-social/company-1-c.jpg", "flow-social/company-1-d.jpg"], format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, ok.deps)
    expect(r2.ok && "layoutFallback" in r2).toBe(false)
    const wizard = readFileSync(join(process.cwd(), "components/flow/social/new-post-wizard.tsx"), "utf8")
    expect(wizard).toMatch(/done\.layoutFallback &&/)
    expect(wizard).toContain("Mise en page indisponible")
  })

  it("photo d'une autre entreprise : refusée avant tout rendu", async () => {
    const { deps } = mediaDeps()
    const r = await createSocialPost(ctx, { mediaPaths: [TWO[0], "flow-social/company-2-b.jpg"], format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, deps)
    expect(r.ok).toBe(false)
    expect(deps.media.read).not.toHaveBeenCalled()
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })

  it("double envoi des mêmes photos : l'image générée est reconnue, aucune 2e publication ni rendu", async () => {
    const { deps } = mediaDeps()
    const planned = plannedPaths(1, TWO, "side-by-side")
    h.store.findActivePostWithMedia.mockImplementation(async (_c: number, p: string[]) => (JSON.stringify(p) === JSON.stringify(planned) ? 77 : null))
    const r = await createSocialPost(ctx, { mediaPaths: TWO, format: "portrait", caption: "x", when: "evening", bookingId: null, layout: "side-by-side" }, NOW, deps)
    expect(r.ok).toBe(false)
    expect(deps.media.read).not.toHaveBeenCalled()
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })
})

describe("L134 — légende de la bibliothèque à la création", () => {
  it("légende vide : bibliothèque avec les vraies données de la visite et rotation (5 dernières de l'entreprise)", async () => {
    h.store.recentPostCaptions.mockResolvedValue(["Retrouver le reflet.\n\nTexte"])
    await createSocialPost(ctx, { mediaPaths: [TWO[0]], format: "portrait", caption: "  ", when: "evening", bookingId: 501 }, NOW)
    expect(h.store.recentPostCaptions).toHaveBeenCalledWith(1, 5)
    expect(h.store.getVisitPostDetails).toHaveBeenCalledWith(1, 501)
    const caption = (h.store.insertPost.mock.calls[0][0] as { caption: string }).caption
    expect(caption.split("\n")[0]).toBe("La lumière ne ment pas.")
    expect(caption).toContain("Sur ce Peugeot 3008")
    expect(caption).toContain("4 h 30 de travail.")
    expect(caption).toContain("#detailingannecy")
  })

  it("visite d'une autre entreprise : refusée", async () => {
    const r = await createSocialPost(ctx, { mediaPaths: [TWO[0]], format: "portrait", caption: "", when: "evening", bookingId: 601 }, NOW)
    expect(r.ok).toBe(false)
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })

  it("emoji retirés du texte saisi ; texte fait seulement d'emoji → légende de la bibliothèque", async () => {
    await createSocialPost(ctx, { mediaPaths: [TWO[0]], format: "portrait", caption: "✨ Top 🔥 résultat 🚀", when: "evening", bookingId: null }, NOW)
    expect((h.store.insertPost.mock.calls[0][0] as { caption: string }).caption).toBe("Top résultat")
    h.store.findActivePostWithMedia.mockResolvedValue(null)
    await createSocialPost(ctx, { mediaPaths: [TWO[1]], format: "portrait", caption: "🔥🔥", when: "evening", bookingId: null }, NOW)
    const c2 = (h.store.insertPost.mock.calls[1][0] as { caption: string }).caption
    expect(c2.length).toBeGreaterThan(10)
    expect(c2).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it("suggestion : rotation lue pour CETTE entreprise seulement", async () => {
    h.store.recentPostCaptions.mockImplementation(async (companyId: number) => (companyId === 1 ? ["Retrouver le reflet.\n\nx"] : []))
    const a = await suggestPost(1, { visit: POLISH_VISIT, city: "Annecy" })
    const b = await suggestPost(2, { visit: POLISH_VISIT, city: "Annecy" })
    expect(a.caption.split("\n")[0]).toBe("La lumière ne ment pas.")
    expect(b.caption.split("\n")[0]).toBe("Retrouver le reflet.")
    expect(a.layout).toBe("side-by-side")
    expect(h.store.recentPostCaptions.mock.calls.map((c) => c[0])).toEqual([1, 2])
  })
})

describe("L134 — assistant et action", () => {
  const wizard = read("components/flow/social/new-post-wizard.tsx")
  it("boutons « Côte à côte » / « Glisser », plus de Carré / Portrait, rappel affiché", () => {
    expect(wizard).toContain("texts.sideBySide")
    expect(wizard).toContain("texts.swipe")
    expect(wizard).not.toMatch(/"Carré"|"Portrait"|setFormat/)
    expect(wizard).toContain("texts.reminder")
    expect(wizard).toMatch(/layout: lay/)
    const page = read("app/admin/(dashboard)/flow/instagram/nouvelle/page.tsx")
    expect(page).toContain("sideBySide: visuals.layouts.sideBySide")
    expect(page).toContain("reminder: visuals.reminder")
  })

  it("le rappel exact vient du pack", async () => {
    const { getFlowSocialPack } = await import("@/lib/flow/social/pack")
    const { visuals } = getFlowSocialPack()
    expect(visuals.reminder).toBe("Vérifiez que la plaque et les visages ne sont pas visibles, et que votre client est d'accord.")
    expect(visuals.layouts).toEqual({ sideBySide: "Côte à côte", swipe: "Glisser" })
    expect(visuals.swipeHint).toBe("Glisse pour voir l'après")
  })

  it("action : couleur de la marque et format transmis depuis la garde serveur", () => {
    const actions = read("app/admin/(dashboard)/flow/instagram/actions.ts")
    expect(actions).toContain("brandColor: ctx.tenant.brandPrimary")
    expect(actions).toContain("layout: input?.layout")
    const page = read("app/admin/(dashboard)/flow/instagram/nouvelle/page.tsx")
    expect(page).toContain("getVisitPostDetails(companyId")
    expect(page).toContain("suggestPost(companyId")
  })

  it("« Glisser » sur ordinateur : les deux images côte à côte sur toute la largeur, légende dessous (revue)", () => {
    expect(wizard).toMatch(/swipePair \? "md:col-span-2 md:grid md:grid-cols-2 md:overflow-visible"/)
    expect(wizard).toContain('w-[88%] md:w-auto')
    expect(wizard).toMatch(/\$\{swipePair \? "md:col-span-2" : ""\}/)
    expect(wizard).toContain("rows={12}")
  })

  it("aperçu : couleur de la marque des étiquettes, venant du serveur (revue)", () => {
    expect(wizard).toContain("style={pillStyle}")
    const page = read("app/admin/(dashboard)/flow/instagram/nouvelle/page.tsx")
    expect(page).toContain("safeBrandColor(ctx.tenant.brandPrimary)")
    expect(page).toContain("labelColors={brand ? { background: brand, color: textOn(brand) } : null}")
  })
})
