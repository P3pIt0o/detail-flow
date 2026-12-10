import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { buildTodayModel, type TodayData } from "@/lib/admin/today"
import { computeExpiry, isUsableCard } from "@/lib/gift-cards/logic"

describe("L74 — carte expirée (décision du 06/12)", () => {
  it("un solde recrédité ne réactive pas une carte expirée : 12 mois jamais prolongés", () => {
    const expiresAt = computeExpiry(new Date("2025-01-15T10:00:00Z"))
    expect(isUsableCard({ status: "active", balanceCents: 5000, expiresAt }, new Date("2026-12-10T10:00:00Z"))).toBe(false)
  })
})

const read = (f: string) => readFileSync(resolve(process.cwd(), f), "utf8")

const booking = (over: Partial<TodayData["todayBookings"][number]>): TodayData["todayBookings"][number] => ({
  id: 5,
  customerName: "MARTIN Camille",
  customerPhone: "06",
  address: "1 rue",
  startTime: "14:00",
  status: "confirmed",
  totalCents: 21000,
  depositCents: 0,
  paidOnlineCents: 0,
  isDemo: false,
  locationType: null,
  items: [],
  ...over,
})

const data = (b: TodayData["todayBookings"][number]): TodayData =>
  ({
    today: "2026-12-10",
    settings: { businessName: "A", businessPhone: "1", businessAddress: "1", billingConfirmed: true, mobileEnabled: true, workshopEnabled: false, workshopAddress: "", workshopPostalCode: "", workshopCity: "", hasBaseLocation: true, vatEnabled: false },
    serviceCount: 1,
    vehicleTypeCount: 1,
    openDayCount: 1,
    publishedPage: true,
    hasBooking: true,
    todayBookings: [b],
    nextBooking: null,
    lapsed: null,
    pendingDeposit: 0,
    requests: { newCount: 0, acceptedCount: 0, quoteSentCount: 0, firstActionId: null },
    unpaid: { count: 0, cents: 0, currencies: [], firstId: null },
    subscriptionRequests: 0,
    cancellationRequests: 0,
    leadsDue: 0,
    figures: null,
  }) as unknown as TodayData

const ctx = { href: (p: string) => p, intent: null, customSiteKey: null, distributionMode: null, siteTextComplete: true, paymentsEnabled: false, shareUrl: "https://x.fr" }
const first = (b: TodayData["todayBookings"][number]) => buildTodayModel(data(b), ctx).day!.list[0]

describe("L74 — « Aujourd'hui » déduit la carte cadeau (aucun double encaissement)", () => {
  it("rendez-vous réglé en totalité par carte : payé, aucun montant à encaisser", () => {
    const a = first(booking({ giftCents: 21000 }))
    expect(a.paidInFull).toBe(true)
    expect(a.amountCents).toBeNull()
  })

  it("carte partielle : pas « payé en totalité », mais plus de montant à encaisser en entier", () => {
    const a = first(booking({ giftCents: 5000 }))
    expect(a.paidInFull).toBe(false)
    expect(a.amountCents).toBeNull()
  })

  it("sans carte : comportement inchangé", () => {
    const a = first(booking({}))
    expect(a.amountCents).toBe(21000)
    expect(a.paidInFull).toBe(false)
  })

  it("carte + acompte payé en ligne : la facture déduit max(acompte, carte), pas de fausse alerte", () => {
    const a = first(booking({ depositCents: 6000, paidOnlineCents: 1000, giftCents: 5000 }))
    expect(a.paymentNotes.join(" ")).toContain("déjà déduit")
  })
})

describe("L74 — recalage après intégration de main", () => {
  it("requête « Aujourd'hui » : part carte lue par tenant, tolérante à la table absente", () => {
    const q = read("lib/admin/today-query.ts")
    expect(q).toMatch(/gift_card_redemptions r\s+where r\."companyId" = \$\{cid\} and r\."bookingId" = bk\.id and r\.status = 'consumed'/)
  })

  it("« Fin de visite » déduit la carte cadeau du reste à payer", () => {
    const p = read("app/admin/(dashboard)/reservations/[id]/fin-de-visite/page.tsx")
    expect(p).toContain("getBookingGiftSummary(companyId, booking.id)")
    expect(p).toMatch(/paidOnline \+ gift/)
  })

  it("« Appliquer » déduit tout de suite quand il reste à payer par carte bancaire", () => {
    const f = read("components/booking/gift-card-field.tsx")
    expect(f).toMatch(/if \(res\.stripeCents > 0\) \{\s+onApply\(/)
    expect(f).not.toContain("Payer le reste")
  })

  it("site sur mesure Cleanyzer : bouton « Offrir » seulement si la vente est ouverte pour le tenant", () => {
    const h = read("components/custom-sites/cleanyzer/home-page.tsx")
    expect(h).toContain("isGiftCardSaleAvailable(data.tenant.id)")
    expect(h).toContain('href="/cartes-cadeaux"')
  })

  it("e-mails de paiement : lignes carte cadeau dans le nouveau gabarit, rien sans carte", () => {
    const t = read("lib/email/templates.ts")
    expect(t).toMatch(/if \(b\.gift\) \{\s+rows\.push\(\["Réglé par carte cadeau"/)
  })
})
