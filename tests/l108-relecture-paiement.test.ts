import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

/** L108 — relecture du paiement au retour : prouvée par exécution (un seul rafraîchissement, ~5 s). */

const h = vi.hoisted(() => ({ refresh: vi.fn(), cleanups: [] as Array<() => void> }))

vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>()
  return {
    ...actual,
    useEffect: (fn: () => void | (() => void)) => {
      const cleanup = fn()
      if (typeof cleanup === "function") h.cleanups.push(cleanup)
    },
  }
})
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }))

import { BookingLinkPaymentRecheck, PAYMENT_RECHECK_DELAY_MS } from "@/components/booking-link/booking-link-draft-clear"

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("window", { setTimeout, clearTimeout })
  h.refresh.mockClear()
  h.cleanups.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("L108 relecture unique du paiement (exécution)", () => {
  it("aucun rafraîchissement avant le délai, un seul après, jamais de boucle", () => {
    BookingLinkPaymentRecheck()
    vi.advanceTimersByTime(PAYMENT_RECHECK_DELAY_MS - 1)
    expect(h.refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10 * PAYMENT_RECHECK_DELAY_MS)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  it("démontage avant le délai : aucun rafraîchissement", () => {
    BookingLinkPaymentRecheck()
    h.cleanups.forEach((c) => c())
    vi.advanceTimersByTime(PAYMENT_RECHECK_DELAY_MS * 2)
    expect(h.refresh).not.toHaveBeenCalled()
  })
})
