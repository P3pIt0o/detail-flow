import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  tenant: { id: 1, name: "Éclat Auto", slug: "a", timezone: "Europe/Paris" } as unknown,
  limited: false,
  byRef: vi.fn(),
  byToken: vi.fn(),
}))

vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/tenant", () => ({ resolveRequestTenant: async () => m.tenant }))
vi.mock("@/lib/booking/rate-limit", () => ({ isAgendaRateLimited: async () => m.limited }))
vi.mock("@/lib/booking/queries", () => ({ getBookingByReference: m.byRef, getBookingByManageToken: m.byToken }))

import { GET } from "@/app/(site)/reservation/agenda/route"

const data = (status = "confirmed", address = "12 rue des Lilas") => ({
  booking: {
    reference: "DF-1",
    date: "2026-06-10",
    startTime: "09:00",
    endTime: "10:00",
    address,
    totalDurationMin: 60,
    status,
    manageToken: "SECRETTOKEN",
    totalCents: 12345,
    customerPhone: "0601020304",
    customerEmail: "c@x.fr",
    companyId: 1,
  },
  items: [{ serviceName: "Lavage" }],
})
const get = (qs: string) => GET(new Request(`https://x.test/reservation/agenda?${qs}`))

beforeEach(() => {
  m.tenant = { id: 1, name: "Éclat Auto", slug: "a", timezone: "Europe/Paris" }
  m.limited = false
  m.byRef.mockReset()
  m.byToken.mockReset()
})

describe("L69 — route /reservation/agenda", () => {
  it("renvoie un .ics par référence, requête scopée au tenant du serveur", async () => {
    m.byRef.mockResolvedValue(data())
    const r = await get("ref=DF-1&companyId=999")
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("text/calendar; charset=utf-8")
    expect(r.headers.get("content-disposition")).toContain("rendez-vous.ics")
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(m.byRef).toHaveBeenCalledWith("DF-1", 1)
    const body = await r.text()
    expect(body).toContain("SUMMARY:Lavage — Éclat Auto")
    for (const secret of ["SECRETTOKEN", "12345", "0601020304", "c@x.fr"]) expect(body).not.toContain(secret)
  })

  it("par jeton, scopé au tenant", async () => {
    m.byToken.mockResolvedValue(data())
    expect((await get("token=abc")).status).toBe(200)
    expect(m.byToken).toHaveBeenCalledWith("abc", 1)
  })

  it("C3 : réservation d'un autre tenant, inconnue, annulée, sans paramètre → 404 générique", async () => {
    m.byRef.mockResolvedValue(null)
    m.byToken.mockResolvedValue(null)
    for (const qs of ["ref=DF-A", "token=tokenA", ""]) {
      const r = await get(qs)
      expect(r.status).toBe(404)
      expect(await r.text()).toBe("Introuvable")
    }
    m.byRef.mockResolvedValue(data("cancelled"))
    expect((await get("ref=DF-1")).status).toBe(404)
  })

  it("C3 : le tenant B ne voit pas la réservation du tenant A", async () => {
    const onlyA = async (_: string, companyId: number) => (companyId === 1 ? data() : null)
    m.byRef.mockImplementation(onlyA)
    m.byToken.mockImplementation(onlyA)
    m.tenant = { id: 2, name: "Autre", slug: "b", timezone: "Europe/Paris" }
    for (const qs of ["ref=DF-1", "token=abc"]) expect((await get(qs)).status).toBe(404)
  })

  it("pas de tenant → 404 ; adresse vide → pas de LOCATION", async () => {
    m.tenant = null
    expect((await get("ref=DF-1")).status).toBe(404)
    m.tenant = { id: 1, name: "E", slug: "a", timezone: "Europe/Paris" }
    m.byRef.mockResolvedValue(data("confirmed", ""))
    expect(await (await get("ref=DF-1")).text()).not.toContain("LOCATION")
  })

  it("limité → 429 sans lire la base", async () => {
    m.limited = true
    expect((await get("ref=DF-1")).status).toBe(429)
    expect(m.byRef).not.toHaveBeenCalled()
  })
})
