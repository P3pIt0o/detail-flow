import { describe, it, expect, vi } from "vitest"
import {
  directionsUrl,
  distanceKm,
  estimateMinutes,
  fetchGoogleRoute,
  nearbySlots,
  orderStops,
  planDayRoute,
  type Stop,
} from "@/lib/flow/tour"

// Points sur une ligne est-ouest (≈ 0,73 km par 0,01° de longitude à 48,85°).
const base = { lat: 48.85, lng: 2.3 }
const at = (id: number, lngOffset: number, time: string): Stop => ({ id, lat: 48.85, lng: 2.3 + lngOffset, time })

describe("L131 — ordre de passage", () => {
  it("ordre le plus court, aller-retour depuis la base", () => {
    const stops = [at(1, 0.3, "09:00"), at(2, 0.1, "11:00"), at(3, 0.2, "14:00")]
    const r = orderStops(base, stops)
    expect(r.order.map((s) => s.id)).toEqual([2, 3, 1])
    // L'ordre retenu n'est jamais plus long que l'ordre horaire.
    expect(r.km).toBeLessThanOrEqual(orderStops(base, stops, { keepOrder: true }).km)
  })

  it("sans base : chemin ouvert depuis le premier arrêt horaire", () => {
    const stops = [at(1, 0.1, "09:00"), at(2, 0.3, "11:00"), at(3, 0.2, "14:00")]
    expect(orderStops(null, stops).order.map((s) => s.id)).toEqual([1, 3, 2])
  })

  it("au-delà de 8 arrêts : ordre glouton, aucun arrêt perdu", () => {
    const stops = Array.from({ length: 12 }, (_, i) => at(i + 1, ((i * 7) % 12) / 100, "09:00"))
    const r = orderStops(base, stops)
    expect(new Set(r.order.map((s) => s.id)).size).toBe(12)
  })

  it("temps de route estimé : vol d'oiseau × 1,3 à 35 km/h", () => {
    expect(estimateMinutes(35 / 1.3)).toBe(60)
    expect(distanceKm(base, base)).toBe(0)
  })

  it("lien d'itinéraire avec étapes", () => {
    const url = directionsUrl(base, [at(1, 0.1, "09:00"), at(2, 0.2, "10:00")])
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe("https://www.google.com/maps/dir/")
    expect(u.searchParams.get("api")).toBe("1")
    expect(u.searchParams.get("origin")).toBe("48.85,2.3")
    expect(u.searchParams.get("destination")).toBe("48.85,2.3")
    expect(u.searchParams.get("waypoints")).toBe("48.85,2.4|48.85,2.5")
    expect(u.searchParams.get("travelmode")).toBe("driving")
    const open = new URL(directionsUrl(null, [at(1, 0.1, "09:00"), at(2, 0.2, "10:00")]))
    expect(open.searchParams.get("origin")).toBe("48.85,2.4")
    expect(open.searchParams.get("destination")).toBe("48.85,2.5")
    expect(open.searchParams.get("waypoints")).toBeNull()
  })
})

describe("L131 — créneaux conseillés", () => {
  const slots = ["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"]
  const client = { lat: 48.85, lng: 2.3 }

  it("créneaux proches en heure d'un rendez-vous voisin, 3 au plus", () => {
    const sameDay = [{ lat: 48.85, lng: 2.33, time: "13:00" }] // ≈ 2,2 km
    expect(nearbySlots(slots, sameDay, client)).toEqual(["14:00", "11:00", "15:00"])
  })

  it("aucun créneau retiré ni ajouté", () => {
    const sameDay = [{ lat: 48.85, lng: 2.33, time: "13:00" }]
    const advised = nearbySlots(slots, sameDay, client)
    for (const s of advised) expect(slots).toContain(s)
    expect(nearbySlots(["10:00"], sameDay, client)).toEqual(["10:00"])
    expect(nearbySlots([], sameDay, client)).toEqual([])
  })

  it("rayon 5 km : un rendez-vous plus loin ne compte pas", () => {
    expect(nearbySlots(slots, [{ lat: 48.85, lng: 2.38, time: "13:00" }], client)).toEqual([]) // ≈ 5,9 km
    expect(nearbySlots(slots, [{ lat: 48.85, lng: 2.36, time: "13:00" }], client)).toHaveLength(3) // ≈ 4,4 km
  })
})

describe("L131 — calcul d'itinéraire (Google simulé)", () => {
  const stops = [at(1, 0.3, "09:00"), at(2, 0.1, "11:00"), at(3, 0.2, "14:00")]
  const google = (order: number[], seconds: number[]) =>
    vi.fn(async (_url: string) =>
      new Response(JSON.stringify({ status: "OK", routes: [{ waypoint_order: order, legs: seconds.map((s) => ({ duration: { value: s } })) }] })),
    )

  it("Google répond : ordre et durée réels", async () => {
    const fetchImpl = google([1, 2, 0], [600, 600, 600, 1200])
    const r = await fetchGoogleRoute({ key: "k", origin: base, stops, fetchImpl })
    expect(r).toEqual({ orderIds: [2, 3, 1], minutes: 50 })
    const url = new URL(String(fetchImpl.mock.calls[0][0]))
    expect(url.searchParams.get("waypoints")).toMatch(/^optimize:true\|/)
  })

  it("réponse invalide ou délai dépassé : null", async () => {
    expect(await fetchGoogleRoute({ key: "k", origin: base, stops, fetchImpl: async () => new Response("{}") })).toBeNull()
    expect(await fetchGoogleRoute({ key: "k", origin: base, stops, fetchImpl: async () => { throw new Error("x") } })).toBeNull()
    const slow = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("abort"))))
    expect(await fetchGoogleRoute({ key: "k", origin: base, stops, fetchImpl: slow, timeoutMs: 10 })).toBeNull()
  })

  it("sans clé : repli local, aucun appel ni réservation de quota", async () => {
    const reserve = vi.fn(async () => true)
    const fetchImpl = vi.fn()
    const r = await planDayRoute({ origin: base, stops, key: undefined, reserve, fetchImpl })
    expect(r.source).toBe("local")
    expect(r.orderIds).toEqual([2, 3, 1])
    expect(reserve).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("limite quotidienne atteinte : repli local sans appel", async () => {
    const fetchImpl = vi.fn()
    const r = await planDayRoute({ origin: base, stops, key: "k", reserve: async () => false, fetchImpl })
    expect(r.source).toBe("local")
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("quota réservé AVANT l'appel ; un échec compte et replie en local", async () => {
    const calls: string[] = []
    const reserve = vi.fn(async () => (calls.push("reserve"), true))
    const fetchImpl = vi.fn(async () => {
      calls.push("fetch")
      return new Response("err", { status: 500 })
    })
    const r = await planDayRoute({ origin: base, stops, key: "k", reserve, fetchImpl })
    expect(calls).toEqual(["reserve", "fetch"])
    expect(r.source).toBe("local")
  })

  it("Google OK : source google", async () => {
    const r = await planDayRoute({ origin: base, stops, key: "k", reserve: async () => true, fetchImpl: google([1, 2, 0], [60, 60, 60, 60]) })
    expect(r).toMatchObject({ source: "google", orderIds: [2, 3, 1], minutes: 4 })
  })

  it("moins de 2 arrêts ou sans base : aucun appel Google", async () => {
    const fetchImpl = vi.fn()
    const reserve = vi.fn(async () => true)
    await planDayRoute({ origin: base, stops: [stops[0]], key: "k", reserve, fetchImpl })
    await planDayRoute({ origin: null, stops, key: "k", reserve, fetchImpl })
    expect(reserve).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
