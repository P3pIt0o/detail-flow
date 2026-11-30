import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  clampRadiusKm,
  fetchPlaces,
  nearbyProspects,
  placesMaxPerDay,
  placesMaxResults,
  runProspectSearch,
  PROSPECT_ERRORS,
  type FoundPlace,
} from "@/lib/flow/prospects"
import { contextFromRaw } from "@/lib/flow/query"
import { angleFor, findService, firstNameOf, priceLabel, prospectMessages, prospectView, rankCategories, searchBanner, type CatalogItem } from "@/lib/flow/angles"
import { getFlowProspectsPack, FLOW_ACTION_KEYS } from "@/lib/flow/pack"
import { getFlowPack } from "@/lib/flow/packs"
import { buildWeekPlan, type FlowContext } from "@/lib/flow/plan"
import { defaultProfile } from "@/lib/flow/types"

/** L126 — prospection Flow : logique pure (Google simulé, aucun appel réseau). */

const texts = getFlowProspectsPack()
const CENTER = { lat: 43.6, lng: 1.44 }
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

const place = (i: number, dLat = 0.01 * i): FoundPlace => ({
  placeId: `place_${i}_abcdefghij`,
  name: `Entreprise ${i}`,
  address: null,
  city: "Blagnac",
  phone: `05 61 00 00 ${String(i).padStart(2, "0")}`,
  website: null,
  lat: CENTER.lat + dLat,
  lng: CENTER.lng,
})

const googleBody = (n: number, dLat = 0.01) => ({
  places: Array.from({ length: n }, (_, i) => ({
    id: `place_${i}_abcdefghij`,
    displayName: { text: `Entreprise ${i}` },
    formattedAddress: `${i} rue Haute, 31700 Blagnac, France`,
    location: { latitude: CENTER.lat + dLat * i, longitude: CENTER.lng },
    nationalPhoneNumber: `05 61 00 00 ${String(i).padStart(2, "0")}`,
    websiteUri: i === 0 ? "javascript:alert(1)" : `https://site${i}.fr`,
  })),
})

const okFetch = (body: unknown) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }))

const baseDeps = () => ({
  key: "SECRET_KEY_X" as string | undefined,
  center: CENTER as { lat: number; lng: number } | null,
  query: "q",
  radiusKm: 20,
  maxResults: 20,
  maxPerDay: 3,
  ready: vi.fn(async () => true),
  reserve: vi.fn(async () => true),
  save: vi.fn(async (p: unknown[]) => ({ added: p.length, existing: 0 })),
})

describe("L126 — réglages et bornes", () => {
  it("rayon borné 1–50 km, 20 km par défaut", () => {
    expect(clampRadiusKm(undefined)).toBe(20)
    expect(clampRadiusKm("abc")).toBe(20)
    expect(clampRadiusKm(0)).toBe(1)
    expect(clampRadiusKm(500)).toBe(50)
    expect(clampRadiusKm("30")).toBe(30)
  })

  it("20 résultats max par recherche, 3 recherches par jour par défaut ; 0 = désactivé", () => {
    expect(placesMaxResults({})).toBe(20)
    expect(placesMaxResults({ FLOW_PLACES_MAX_RESULTS: "50" })).toBe(20)
    expect(placesMaxResults({ FLOW_PLACES_MAX_RESULTS: "5" })).toBe(5)
    expect(placesMaxPerDay({})).toBe(3)
    expect(placesMaxPerDay({ FLOW_PLACES_MAX_PER_DAY: "0" })).toBe(0)
    expect(placesMaxPerDay({ FLOW_PLACES_MAX_PER_DAY: "-2" })).toBe(3)
  })
})

describe("L126 — recherche (Google simulé)", () => {
  it("aucune requête sans clé, ni quota désactivé", async () => {
    for (const patch of [{ key: undefined }, { key: "  " }, { maxPerDay: 0 }]) {
      const d = { ...baseDeps(), ...patch }
      const f = okFetch(googleBody(3))
      const r = await runProspectSearch({ ...d, fetchImpl: f })
      expect(r).toMatchObject({ ok: false, error: "La recherche de prospects n'est pas encore activée." })
      expect(f).not.toHaveBeenCalled()
      expect(d.reserve).not.toHaveBeenCalled()
    }
  })

  it("aucune requête sans adresse de départ ni avant la migration", async () => {
    const f = okFetch(googleBody(3))
    const noAddr = { ...baseDeps(), center: null }
    expect(await runProspectSearch({ ...noAddr, fetchImpl: f })).toMatchObject({ ok: false, reason: "no_address" })
    const notReady = { ...baseDeps(), ready: vi.fn(async () => false) }
    expect(await runProspectSearch({ ...notReady, fetchImpl: f })).toMatchObject({ ok: false, error: PROSPECT_ERRORS.notReady })
    expect(f).not.toHaveBeenCalled()
    expect(notReady.reserve).not.toHaveBeenCalled()
  })

  it("quota du jour atteint : message clair, aucun appel Google", async () => {
    const d = { ...baseDeps(), reserve: vi.fn(async () => false) }
    const f = okFetch(googleBody(3))
    const r = await runProspectSearch({ ...d, fetchImpl: f })
    expect(r).toMatchObject({ ok: false, error: "Vous avez fait vos 3 recherches du jour. Revenez demain." })
    expect(f).not.toHaveBeenCalled()
  })

  it("revue : panne de la base à la réservation ≠ quota atteint (message d'échec, aucun appel Google)", async () => {
    const d = { ...baseDeps(), reserve: vi.fn(async () => "error" as const) }
    const f = okFetch(googleBody(3))
    const r = await runProspectSearch({ ...d, fetchImpl: f })
    expect(r).toMatchObject({ ok: false, reason: "failed", error: PROSPECT_ERRORS.failed })
    expect(r.ok ? "" : r.error).not.toContain("recherches du jour")
    expect(f).not.toHaveBeenCalled()
  })

  it("place réservée AVANT l'appel ; un échec Google compte et n'enregistre rien", async () => {
    const order: string[] = []
    const d = { ...baseDeps(), reserve: vi.fn(async () => (order.push("reserve"), true)) }
    const f = vi.fn(async () => (order.push("fetch"), new Response("err", { status: 500 })))
    const r = await runProspectSearch({ ...d, fetchImpl: f })
    expect(order).toEqual(["reserve", "fetch"])
    expect(r).toMatchObject({ ok: false, reason: "failed" })
    expect(d.save).not.toHaveBeenCalled()
  })

  it("requête serveur : clé en en-tête, biais circulaire au rayon, 20 résultats max, champs limités", async () => {
    const f = okFetch(googleBody(3))
    await runProspectSearch({ ...baseDeps(), radiusKm: 30, fetchImpl: f })
    const [url, init] = f.mock.calls[0]
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText")
    expect(url).not.toContain("SECRET_KEY_X")
    expect(String(init?.body)).not.toContain("SECRET_KEY_X")
    const headers = init?.headers as Record<string, string>
    expect(headers["X-Goog-Api-Key"]).toBe("SECRET_KEY_X")
    expect(headers["X-Goog-FieldMask"]).not.toContain("*")
    const body = JSON.parse(String(init?.body))
    expect(body.pageSize).toBe(20)
    expect(body.locationBias.circle).toEqual({ center: { latitude: CENTER.lat, longitude: CENTER.lng }, radius: 30000 })
  })

  it("filtre au rayon, du plus proche au plus loin, 20 au plus", async () => {
    // 30 lieux espacés de ~1,1 km : seuls ceux à 20 km au plus restent, 20 au maximum.
    const f = okFetch(googleBody(30))
    const r = await runProspectSearch({ ...baseDeps(), fetchImpl: f })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.prospects.length).toBeLessThanOrEqual(20)
    expect(r.prospects.every((p) => p.distanceKm <= 20)).toBe(true)
    expect(r.prospects.map((p) => p.distanceKm)).toEqual([...r.prospects.map((p) => p.distanceKm)].sort((a, b) => a - b))
    const near = nearbyProspects([place(1), place(30)], CENTER, 10, 20)
    expect(near.map((p) => p.name)).toEqual(["Entreprise 1"])
  })

  it("lecture des lieux : ville, téléphone, site http(s) seulement", async () => {
    const places = await fetchPlaces({ key: "k", query: "q", center: CENTER, radiusKm: 20, max: 20, fetchImpl: okFetch(googleBody(2)) })
    expect(places?.[0]).toMatchObject({ city: "Blagnac", phone: "05 61 00 00 00", website: null })
    expect(places?.[1].website).toBe("https://site1.fr/")
    expect(await fetchPlaces({ key: "k", query: "q", center: CENTER, radiusKm: 20, max: 20, fetchImpl: vi.fn(async () => { throw new Error("x") }) })).toBeNull()
  })
})

const catalog: CatalogItem[] = [
  { name: "Nettoyage complet", priceCents: 8900, fromPrice: false },
  { name: "Céramique", priceCents: 39000, fromPrice: false },
  { name: "Lavage extérieur", priceCents: 3500, fromPrice: true },
]

describe("L126 — angles et formule (vraies prestations, vrais prix)", () => {
  it("chaque type d'entreprise a un angle ; formule = passages × prix réel du catalogue", () => {
    expect(texts.categories.map((c) => c.id)).toEqual(["repair_shops", "used_dealers", "rentals", "dealerships", "fleets"])
    for (const cat of texts.categories) {
      const a = angleFor(cat, texts, catalog, true)
      expect(a.service, cat.id).not.toBeNull()
      expect(a.missing, cat.id).toBeNull()
      expect(a.formula, cat.id).toContain(`« ${a.service!.name} »`)
      expect(a.formula, cat.id).toContain(priceLabel(a.service!))
      // Tout montant cité vient du catalogue (prix ou passages × prix).
      const allowed = new Set<string>()
      for (const c of catalog) for (const n of [1, cat.angle.visits ?? 1]) allowed.add(priceLabel(c, n * c.priceCents).replace("à partir de ", ""))
      for (const m of a.formula!.match(/\d[\d\s ]*(,\d+)? €/g) ?? []) expect(allowed.has(m), `${cat.id} ${m}`).toBe(true)
    }
    const shop = angleFor(texts.categories[0], texts, catalog, true)
    expect(shop.formula).toBe(
      "Préparation avant restitution, 4 par mois : 4 × votre prix « Nettoyage complet » (89 €) = 356 € par mois.",
    )
    // Décision du 30/11 : total mensuel affiché SEULEMENT pour le garage (aperçu validé l.179).
    const from = angleFor(texts.categories[0], texts, [{ name: "Nettoyage complet", priceCents: 8950, fromPrice: true }], true)
    expect(from.formula).toBe(
      "Préparation avant restitution, 4 par mois : 4 × votre prix « Nettoyage complet » (à partir de 89,50 €) = à partir de 358 € par mois.",
    )
    expect(shop.bonus).toBe("Autre idée : valorisation (« Céramique » 390 €) pour les véhicules haut de gamme.")
  })

  it("revue : passages seulement pour le garage (exemple de la fiche) ; ailleurs, prix unitaire seul", () => {
    for (const cat of texts.categories.slice(1)) {
      const a = angleFor(cat, texts, catalog, true)
      expect(cat.angle.visits, cat.id).toBeNull()
      expect(a.formula, cat.id).not.toMatch(/par mois|×|passage|=/)
      expect(a.formula, cat.id).toBe(`${cat.angle.offer} : votre prix « ${a.service!.name} » (${priceLabel(a.service!)}) par véhicule.`)
    }
    expect(texts.categories[0].angle.visits).toBe(4)
  })

  it("prix « à partir de » quand la prestation a plusieurs prix", () => {
    const fleets = angleFor(texts.categories[4], texts, [catalog[2]], true)
    expect(fleets.formula).toContain("(à partir de 35 €) par véhicule")
  })

  it("prestation utile absente : signalée, aucune formule ni prix inventé", () => {
    const a = angleFor(texts.categories[0], texts, [{ name: "Céramique", priceCents: 39000, fromPrice: false }], true)
    expect(a.formula).toBeNull()
    expect(a.missing).toBe("Ajoutez une prestation « Préparation avant vente » pour démarcher les garages.")
    expect(angleFor(texts.categories[0], texts, [], true).missing).toContain("Ajoutez une prestation")
    // Une prestation à 0 € n'est jamais utilisée pour chiffrer.
    expect(findService([{ name: "Nettoyage complet", priceCents: 0, fromPrice: false }], ["complet"])).toBeNull()
  })

  it("revue : une prestation de valorisation ne sert jamais de base à l'offre principale", () => {
    const tricky: CatalogItem[] = [
      { name: "Céramique complète", priceCents: 49000, fromPrice: false },
      { name: "Préparation polissage", priceCents: 29000, fromPrice: false },
    ]
    const a = angleFor(texts.categories[0], texts, tricky, true)
    expect(a.service).toBeNull()
    expect(a.missing).toContain("Ajoutez une prestation")
    const ok = angleFor(texts.categories[0], texts, [...tricky, { name: "Nettoyage complet", priceCents: 8900, fromPrice: false }], true)
    expect(ok.service?.name).toBe("Nettoyage complet")
    expect(ok.bonus).toContain("« Céramique complète » 490 €")
  })

  it("classement : prestation présente et déplacement possible en premier", () => {
    const onlyMaintenance: CatalogItem[] = [{ name: "Entretien extérieur", priceCents: 4000, fromPrice: false }]
    expect(rankCategories(texts, onlyMaintenance, true)[0].category.id).toBe("fleets")
    const ranked = rankCategories(texts, onlyMaintenance, false)
    expect(ranked[ranked.length - 1].category.id).not.toBe("fleets")
    const all = rankCategories(texts, catalog, false)
    expect(all[all.length - 1].category.id).toBe("fleets")
    expect(all[all.length - 1].angle.why).toBe("Proposez-leur de déposer les véhicules à votre atelier.")
    expect(rankCategories(texts, catalog, true).map((r) => r.category.id)).toEqual(texts.categories.map((c) => c.id))
  })
})

describe("L126 — messages par canal", () => {
  const view = (cat: string, cat2: CatalogItem[], city: string | null) =>
    prospectView(
      { id: 1, name: "Garage Martin Auto", phone: null, status: "NEW", contactedAt: null, nextFollowUpAt: null, categoryId: cat, city, distanceKm: 4.2, website: null, due: false },
      texts,
      { business: "Brillance Auto", businessCity: "Toulouse", catalog: cat2, mobile: true },
    )

  it("4 canaux remplis, vouvoiement, prospect / ville / entreprise présents, jamais « undefined »", () => {
    for (const cat of texts.categories) {
      for (const cata of [catalog, []]) {
        for (const city of ["Blagnac", null]) {
          const m = view(cat.id, cata, city).messages!
          const all = [m.visit, m.phone, m.email.subject, m.email.body, m.linkedin.text]
          for (const s of all) {
            expect(s.trim().length, cat.id).toBeGreaterThan(10)
            expect(s, cat.id).not.toMatch(/undefined|null|NaN|\$\{/)
            expect(s, cat.id).not.toMatch(/\btu\b|\bton\b|\bta\b|\btes\b/i)
          }
          for (const s of [m.visit, m.phone, m.email.body, m.linkedin.text]) {
            expect(s).toContain("Brillance Auto")
            expect(s).toMatch(/\bvous\b|\bvos\b/i)
          }
          // Visite = sur place, face au prospect (aperçu validé) : son nom n'est pas répété.
          for (const s of [m.phone, m.email.body, m.linkedin.text]) expect(s).toContain("Garage Martin Auto")
          if (city) for (const s of [m.phone, m.email.body]) expect(s).toContain(city)
          expect(m.email.href.startsWith("mailto:?subject=")).toBe(true)
          expect(m.linkedin.href).toBe("https://www.linkedin.com/search/results/companies/?keywords=Garage%20Martin%20Auto")
        }
      }
    }
  })

  it("revue : objet de l'e-mail conforme à l'aperçu validé", () => {
    expect(view("repair_shops", catalog, "Blagnac").messages!.email.subject).toBe("Préparation de vos véhicules à Blagnac")
    expect(view("rentals", catalog, null).messages!.email.subject).toBe("Remise en état de vos véhicules")
    expect(view("fleets", catalog, "Colomiers").messages!.email.subject).toBe("Entretien de vos véhicules à Colomiers")
  })

  it("essai sur un premier véhicule au prix réel de la prestation", () => {
    const m = view("repair_shops", catalog, "Blagnac").messages!
    // Formulation de l'aperçu validé.
    expect(m.visit).toBe(
      "Bonjour, je suis Brillance Auto, à Toulouse. Je prépare les véhicules avant restitution ou avant vente : intérieur et extérieur. " +
        "Je vous propose d'essayer sur un premier véhicule, au prix de mon « Nettoyage complet » (89 €). Puis-je vous laisser ma carte ?",
    )
    for (const cat of texts.categories) expect(cat.angle.intro, cat.id).toMatch(/^J(e |')/)
    expect(view("repair_shops", [], "Blagnac").messages!.visit).not.toMatch(/€/)
  })

  it("décision du 30/11 : message de visite avec le prénom du pro (aperçu validé l.185)", () => {
    const v = prospectView(
      { id: 1, name: "Garage Martin Auto", phone: null, status: "NEW", contactedAt: null, nextFollowUpAt: null, categoryId: "repair_shops", city: "Blagnac", distanceKm: 4.2, website: null, due: false },
      texts,
      { business: "Brillance Auto", businessCity: "Toulouse", catalog, mobile: true, firstName: "Léo" },
    )
    expect(v.messages!.visit).toBe(
      "Bonjour, je suis Léo de Brillance Auto, à Toulouse. Je prépare les véhicules avant restitution ou avant vente : intérieur et extérieur. " +
        "Je vous propose d'essayer sur un premier véhicule, au prix de mon « Nettoyage complet » (89 €). Puis-je vous laisser ma carte ?",
    )
    // Prénom = premier mot du nom du compte ; rien d'exploitable → formulation sans prénom.
    expect(firstNameOf("  Léo   Martin ")).toBe("Léo")
    expect(firstNameOf("")).toBeNull()
    expect(firstNameOf(null)).toBeNull()
    expect(firstNameOf("leo@garage.fr")).toBeNull()
    expect(firstNameOf("x".repeat(41))).toBeNull()
  })

  it("catégorie inconnue en base : aucune fiche inventée", () => {
    const v = view("autre", catalog, null)
    expect(v.angle).toBeNull()
    expect(v.messages).toBeNull()
    const msgs = prospectMessages(texts, { prospect: "X", city: null, business: "B", businessCity: null, offer: "O", pitch: "p", intro: "Je fais i.", service: null, price: null })
    expect(msgs.phone).toContain("X")
    expect(msgs.visit).toContain("Je fais i.")
  })
})

describe("L126 — bandeau après recherche (aperçu validé)", () => {
  it("« 14 garages ajoutés à vos prospects. 3 y étaient déjà. »", () => {
    expect(searchBanner(14, 3, "garages")).toBe("14 garages ajoutés à vos prospects. 3 y étaient déjà.")
    expect(searchBanner(1, 1, "garages")).toBe("1 ajouté à vos prospects. 1 y était déjà.")
    expect(searchBanner(5, 0, "loueurs")).toBe("5 loueurs ajoutés à vos prospects.")
    expect(searchBanner(0, 2, "garages")).toBe("0 garages ajoutés à vos prospects. 2 y étaient déjà.")
    expect(searchBanner(0, 0, "garages")).toBe("Aucun résultat dans ce rayon. Essayez plus loin.")
  })
})

describe("L126 — relance J+3 dans le plan", () => {
  const ctx = (patch: Partial<FlowContext> = {}): FlowContext => ({
    businessName: "Ent",
    city: "Lyon",
    openDayCount: 5,
    serviceCount: 2,
    recentClients: [],
    hasPastClients: false,
    emptyDay: null,
    unpaidCount: 0,
    paymentsReady: false,
    ...patch,
  })
  const NOW = new Date("2026-11-30T10:00:00Z")

  it("relance due → « Relancez N prospects » en tête, ouvre la liste des prospects", () => {
    expect(FLOW_ACTION_KEYS).toContain("prospect_followup")
    const plan = buildWeekPlan(defaultProfile(), ctx({ prospectFollowups: 2 }), getFlowPack(), NOW)
    expect(plan[0]).toMatchObject({ key: "prospect_followup", title: "Relancez 2 prospects", href: "/admin/flow/prospects", cta: "Voir les prospects" })
    // Sans date de contact connue : phrase vraie sans chiffre précis.
    expect(plan[0].why).toBe("Vous les avez contactés il y a 3 jours ou plus.")
    const one = buildWeekPlan(defaultProfile(), ctx({ prospectFollowups: 1 }), getFlowPack(), NOW)[0]
    expect(one.title).toBe("Relancez 1 prospect")
    expect(one.why).toBe("Vous l'avez contacté il y a 3 jours ou plus.")
  })

  it("décision du 30/11 : « Vous les avez contactés il y a N jours. » avec N réel", () => {
    const why = (n: number, d: FlowContext["prospectDays"]) =>
      buildWeekPlan(defaultProfile(), ctx({ prospectFollowups: n, prospectDays: d }), getFlowPack(), NOW)[0].why
    expect(why(2, { min: 3, max: 3 })).toBe("Vous les avez contactés il y a 3 jours.")
    expect(why(2, { min: 3, max: 5 })).toBe("Vous les avez contactés il y a 3 à 5 jours.")
    expect(why(1, { min: 4, max: 4 })).toBe("Vous l'avez contacté il y a 4 jours.")
    expect(why(1, { min: 1, max: 1 })).toBe("Vous l'avez contacté il y a 1 jour.")
    expect(why(1, null)).toBe("Vous l'avez contacté il y a 3 jours ou plus.")
  })

  it("contextFromRaw : jours de contact lus de la base, valeurs invalides ignorées", () => {
    const counts = { businessName: "E", city: null, serviceCount: 1, openDayCount: 1, unpaidCount: 0, paymentsReady: false }
    const raw = (prospectDays: unknown) =>
      contextFromRaw({ profile: null, openWeekdays: [], bookedDates: [], recentClients: [], pastClients: false, prospectFollowups: 2, prospectDays } as never, counts, "2026-11-30", "x")
    expect(raw([3, 5]).prospectDays).toEqual({ min: 3, max: 5 })
    expect(raw([null, null]).prospectDays).toBeNull()
    expect(raw(undefined).prospectDays).toBeNull()
    expect(raw(["a", 2]).prospectDays).toBeNull()
    expect(raw([-1, 2]).prospectDays).toBeNull()
  })

  it("aucune relance due → action absente", () => {
    for (const n of [undefined, 0]) {
      expect(buildWeekPlan(defaultProfile(), ctx({ prospectFollowups: n }), getFlowPack(), NOW).map((a) => a.key)).not.toContain("prospect_followup")
    }
  })
})

describe("L126 — sécurité et réutilisation (lecture du code)", () => {
  it("actions : companyId de la session uniquement, droit flow et showFlow vérifiés", () => {
    const src = read("app/admin/(dashboard)/flow/prospects/actions.ts")
    const guard = src.slice(src.indexOf("async function prospectTenant"), src.indexOf("function today"))
    expect(guard).toContain("requireCompanyMember()")
    expect(guard).toContain('canUseFeature(tenant.id, "flow")')
    expect(guard).toContain("showFlow(")
    expect(src).not.toMatch(/input\??\.(companyId|tenant)/)
    expect(src).not.toMatch(/formData|searchParams/)
    expect(src).toContain("process.env.GOOGLE_MAPS_API_KEY")
  })

  it("page : companyId de la session, droit flow côté serveur, clé Google jamais passée au navigateur", () => {
    const page = read("app/admin/(dashboard)/flow/prospects/page.tsx")
    expect(page).toContain("requireCompanyMember()")
    expect(page).toContain('canUseFeature(company.id, "flow")')
    // La page ne lit la clé que pour savoir si la recherche est activée (un booléen).
    expect(page.match(/GOOGLE_MAPS_API_KEY/g)).toHaveLength(1)
    expect(page).toContain("Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim())")
    for (const f of ["components/flow/prospects-finder.tsx", "components/flow/prospect-card.tsx"]) {
      expect(read(f)).not.toContain("GOOGLE_MAPS_API_KEY")
      expect(read(f)).toContain('"use client"')
    }
  })

  it("aucun mot métier ni nom de marque dans les nouveaux fichiers neutres", () => {
    for (const f of [
      "lib/flow/prospects.ts",
      "lib/flow/angles.ts",
      "lib/flow/prospects-store.ts",
      "components/flow/prospects-finder.tsx",
      "components/flow/prospect-card.tsx",
    ]) {
      const src = read(f).toLowerCase()
      for (const word of ["detailflow", "detailing", "voiture", "véhicule", "vehicule", "jante", "garage", "lavage", "toilett"]) {
        expect(src.includes(word), `${f} contient « ${word} »`).toBe(false)
      }
    }
  })

  it("migration additive et idempotente, en-tête avec l'ordre de déploiement", () => {
    const sql = read("scripts/flow-prospects-migration.sql")
    const code = sql.replace(/--.*$/gm, "")
    expect(code).not.toMatch(/\b(DROP|RENAME|ALTER COLUMN)\b|\bUPDATE\s+"|\bDELETE\s+FROM\b/i)
    expect(code).toMatch(/CREATE TABLE IF NOT EXISTS "flow_prospect_days"/)
    expect(code).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "flow_prospect_days_company_day_idx"/)
    expect(sql).toContain("ORDRE DE DÉPLOIEMENT")
  })

  it("variables documentées dans .env.example", () => {
    const env = read(".env.example")
    expect(env).toMatch(/^FLOW_PLACES_MAX_RESULTS="20"$/m)
    expect(env).toMatch(/^FLOW_PLACES_MAX_PER_DAY="3"$/m)
  })
})
