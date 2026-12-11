import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { giftIncidentMessage } from "@/lib/gift-cards/logic"
import { formatPrice } from "@/lib/format"

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const base = { reference: "DF-1042", code: "CADEAU-AAAA-AAAA", amountCents: 15_000, bookingStatus: "confirmed" }

describe("L74 — messages « à régulariser » de l'admin", () => {
  it("remboursement après la fin : texte de la maquette validée (§15)", () => {
    expect(giftIncidentMessage({ ...base, kind: "refund_after_completion", bookingStatus: "completed" })).toEqual({
      title: "À vérifier",
      text: `réservation DF-1042 terminée, paiement en ligne remboursé. La part réglée par carte (${formatPrice(15_000)}) n'a pas été recréditée.`,
    })
  })

  it("paiement arrivé après annulation : le rendez-vous annulé et Stripe sont cités", () => {
    const m = giftIncidentMessage({ ...base, kind: "not_debited", bookingStatus: "cancelled" })
    expect(m.title).toBe("À vérifier")
    expect(m.text).toMatch(/DF-1042 annulée/)
    expect(m.text).toMatch(/paiement en ligne a quand même été encaissé/)
    expect(m.text).toMatch(/Stripe/)
  })

  it("carte non débitée sur un rendez-vous non annulé : message inchangé", () => {
    expect(giftIncidentMessage({ ...base, kind: "not_debited" })).toEqual({
      title: "Paiement à régulariser",
      text: `réservation DF-1042, carte CADEAU-AAAA-AAAA non débitée de ${formatPrice(15_000)}.`,
    })
  })
})

describe("L74 — câblage des gardes d'annulation, suppression et total baissé", () => {
  it.each([
    ["lib/booking/cancel.ts", "await closeBookingGiftSessions(companyId, existing.id)"],
    ["app/admin/(dashboard)/actions.ts", "await closeBookingGiftSessions(tenant.id, bookingId)"],
    ["app/admin/(dashboard)/reservations/[id]/actions.ts", "await closeBookingGiftSessions(companyId, bookingId)"],
    [
      "app/admin/(dashboard)/reservations/[id]/actions.ts",
      "await closeBookingGiftSessions(companyId, input.bookingId)",
    ],
    [
      "app/admin/(dashboard)/reservations/[id]/actions.ts",
      "await recreditGiftExcessForBooking(tx, companyId, input.bookingId, quote.totalCents)",
    ],
  ])("%s appelle %s", (file, call) => {
    expect(src(file)).toContain(call)
  })

  it("webhook : pas d'e-mail « rendez-vous confirmé » au client si la réservation est annulée", () => {
    const wh = src("app/api/payments/webhook/route.ts")
    expect(wh).toMatch(/giftOutcome === "orphan" && \(await isBookingCancelled\(companyId, bookingId\)\)/)
    expect(wh).toContain("sendPaymentReceivedEmails(bookingId, companyId, { skipClient: true })")
    expect(src("lib/email/notifications.ts")).toMatch(
      /if \(!options\.skipClient\) await dispatchPaymentEmail\(bookingId, companyId, "client"\)/,
    )
  })
})
