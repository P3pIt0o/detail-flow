import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@vercel/firewall", () => ({ checkRateLimit: vi.fn() }))

import { AGENDA_RATE_LIMIT_ID, isAgendaRateLimited } from "@/lib/booking/rate-limit"

const h = new Headers({ "x-real-ip": "1.2.3.4" })

describe("L69 — limite de débit agenda", () => {
  it("limité → true, clé tenant|IP", async () => {
    const check = vi.fn().mockResolvedValue({ rateLimited: true })
    expect(await isAgendaRateLimited(h, 7, { check })).toBe(true)
    expect(check).toHaveBeenCalledWith(AGENDA_RATE_LIMIT_ID, { headers: h, rateLimitKey: "7|1.2.3.4" })
  })
  it("non limité → false ; panne ou erreur du pare-feu → laisse passer", async () => {
    expect(await isAgendaRateLimited(h, 7, { check: async () => ({ rateLimited: false }) })).toBe(false)
    expect(await isAgendaRateLimited(h, 7, { check: async () => ({ rateLimited: false, error: "not-found" }) })).toBe(false)
    expect(await isAgendaRateLimited(h, 7, { check: async () => { throw new Error("down") } })).toBe(false)
  })
})
