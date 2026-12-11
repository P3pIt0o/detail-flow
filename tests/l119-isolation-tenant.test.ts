/**
 * L119 — isolation tenant des e-mails clients de réservation et de facture.
 * Base simulée en mémoire : chaque requête est filtrée par ses conditions `eq`
 * (une requête sans filtre tenant renverrait aussi les lignes du tenant B).
 * Le logo, le slug, le nom et le téléphone du tenant B ne doivent jamais
 * apparaître dans un e-mail du tenant A.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

type Row = Record<string, unknown>
type Cond = { op: "eq"; col: { __t: string; __c: string }; val: unknown } | { op: "and"; c: Cond[] } | { op: "other" }

const store: Record<string, Row[]> = {}
const sent: Array<{ to: string; html: string; replyTo?: string }> = []

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string) =>
    new Proxy({ __t: name } as Record<string | symbol, unknown>, {
      get: (_t, p) => (p === "__t" ? name : typeof p === "symbol" ? undefined : { __t: name, __c: String(p) }),
    })
  const names = ["bookings", "bookingItems", "bookingItemOptions", "companies", "settings", "invoices", "invoiceItems", "invoicePayments", "invoiceEvents"]
  return Object.fromEntries(names.map((n) => [n, table(n)]))
})

vi.mock("drizzle-orm", () => {
  const sql = Object.assign(() => ({ op: "other" }), { raw: () => ({ op: "other" }) })
  return {
    eq: (col: unknown, val: unknown) => ({ op: "eq", col, val }),
    and: (...c: unknown[]) => ({ op: "and", c }),
    gte: () => ({ op: "other" }),
    inArray: () => ({ op: "other" }),
    sql,
  }
})

vi.mock("@/lib/db", () => {
  const matches = (row: Row, cond: Cond | undefined): boolean => {
    if (!cond) return true
    if (cond.op === "eq") return row[cond.col.__c] === cond.val
    if (cond.op === "and") return cond.c.every((c) => matches(row, c))
    return true
  }
  const select = (fields?: Record<string, { __c: string }>) => ({
    from: (t: { __t: string }) => {
      let cond: Cond | undefined
      const run = () =>
        (store[t.__t] ?? [])
          .filter((r) => matches(r, cond))
          .map((r) => (fields ? Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c.__c]])) : r))
      const b = {
        where: (c: Cond) => ((cond = c), b),
        orderBy: () => b,
        limit: () => b,
        then: (res: (v: Row[]) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return b
    },
  })
  const insert = () => ({ values: () => Promise.resolve() })
  return { db: { select, insert } }
})

vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; html: string; replyTo?: string }) => {
    sent.push(m)
    return { ok: true }
  },
}))
vi.mock("@/lib/notifications/runtime", async (orig) => ({
  ...(await orig<typeof import("@/lib/notifications/runtime")>()),
  notificationsRuntimeEnabled: () => true,
}))
vi.mock("@/lib/gift-cards/queries", () => ({ getBookingGiftSummary: async () => ({ cents: 0 }) }))
vi.mock("@/lib/booking/location",() => ({ getBookingLocationType: async () => "client" }))
vi.mock("@/lib/payments/queries", () => ({ claimPaymentEmail: async () => ({ claimed: false }), markPaymentEmail: async () => {} }))
vi.mock("@/lib/payments/refunds", () => ({ claimRefundEmail: async () => ({ claimed: false }), markRefundEmail: async () => {} }))
vi.mock("@/lib/licensing/enforce", () => ({ canCreateWithinLimit: async () => true, LIMIT_REACHED_MESSAGE: "" }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: 1, slug: "atelier-a", name: "Atelier A", logoUrl: "https://blob/a.png" } }),
}))
vi.mock("@/lib/invoice/pdf", () => ({ renderInvoicePdf: async () => Buffer.from("pdf") }))
vi.mock("@/lib/invoice/logo", () => ({ getLogoDataUrl: async () => null }))

const booking = (id: number, companyId: number, name: string): Row => ({
  id, companyId, reference: `REF-${id}`, customerName: name, customerEmail: `${name.toLowerCase()}@client.fr`,
  customerPhone: "0600000000", date: "2026-12-10", startTime: "09:00", endTime: "11:00", totalDurationMin: 120,
  address: "1 rue du Test", servicesCents: 12000, optionsCents: 0, travelFeeCents: 0, totalCents: 12000,
  depositCents: 0, manageToken: `tok-${id}`,
})
const invoice = (id: number, companyId: number): Row => ({
  id, companyId, status: "issued", documentType: "invoice", customerEmail: "client@client.fr", customerName: "Client",
  number: `FAC-${id}`, totalCents: 12000, balanceCents: 0, currencyCode: "EUR", dueDate: null,
  issuerName: null, issuerEmail: null, issuerPhone: null, issuerAddress: null, issuerSiret: null,
  issuerLogoPathname: null, vehicleBrand: null, vehicleModel: null, vehicleTypeName: "Citadine", originalInvoiceId: null,
})

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
  sent.length = 0
  store.companies = [
    { id: 1, name: "Atelier A", slug: "atelier-a", logoUrl: "https://blob/a.png" },
    { id: 2, name: "Atelier B", slug: "atelier-b", logoUrl: "https://blob/b.png" },
  ]
  store.settings = [
    { companyId: 2, businessName: "Brillance Beta", businessEmail: "beta@b.fr", businessPhone: "07 22 22 22 22" },
    { companyId: 1, businessName: "Lustrage Alpha", businessEmail: "alpha@a.fr", businessPhone: "06 11 11 11 11" },
  ]
  store.bookings = [booking(20, 2, "Bob"), booking(10, 1, "Alice")]
  store.bookingItems = [
    { bookingId: 20, serviceName: "Céramique B", vehicleTypeName: "SUV", priceCents: 12000, vehicleBrand: null, vehicleModel: null },
    { bookingId: 10, serviceName: "Lavage A", vehicleTypeName: "Citadine", priceCents: 12000, vehicleBrand: null, vehicleModel: null },
  ]
  store.invoices = [invoice(6, 2), invoice(5, 1)]
  store.invoiceItems = [
    { invoiceId: 6, kind: "service", label: "Céramique B", sortOrder: 0 },
    { invoiceId: 5, kind: "service", label: "Lavage A", sortOrder: 0 },
  ]
})

function expectOnlyTenantA(html: string) {
  expect(html).toContain("company=atelier-a")
  expect(html).toContain("Lustrage Alpha")
  expect(html).toContain("06 11 11 11 11")
  expect(html).not.toContain("atelier-b")
  expect(html).not.toContain("Brillance Beta")
  expect(html).not.toContain("07 22 22 22 22")
  expect(html).not.toContain("Céramique B")
}

describe("L119 — isolation tenant : e-mail de réservation (loadBookingEmailData)", () => {
  it("la confirmation d'une réservation du tenant A porte uniquement le logo, le nom et le téléphone de A", async () => {
    const { sendBookingCreatedEmails } = await import("@/lib/email/notifications")
    await sendBookingCreatedEmails(10)
    const client = sent.find((m) => m.to === "alice@client.fr")
    expect(client).toBeTruthy()
    expectOnlyTenantA(client!.html)
    expect(client!.replyTo).toBe("alpha@a.fr")
  })
})

describe("L119 — isolation tenant : e-mail de facture (sendInvoiceEmail)", () => {
  it("la facture du tenant A porte uniquement le logo, le nom et le téléphone de A", async () => {
    const { sendInvoiceEmail } = await import("@/lib/invoice/actions")
    const res = await sendInvoiceEmail(5)
    expect(res.ok).toBe(true)
    expect(sent).toHaveLength(1)
    expectOnlyTenantA(sent[0].html)
    expect(sent[0].replyTo).toBe("alpha@a.fr")
  })

  it("le tenant A ne peut pas envoyer la facture du tenant B (aucun e-mail)", async () => {
    const { sendInvoiceEmail } = await import("@/lib/invoice/actions")
    const res = await sendInvoiceEmail(6)
    expect(res).toEqual({ ok: false, error: "Facture introuvable." })
    expect(sent).toHaveLength(0)
  })

  it("une facture en brouillon n'est jamais envoyée (pas de pastille « À régler » possible)", async () => {
    store.invoices = [{ ...invoice(5, 1), status: "draft" }]
    const { sendInvoiceEmail } = await import("@/lib/invoice/actions")
    const res = await sendInvoiceEmail(5)
    expect(res.ok).toBe(false)
    expect(sent).toHaveLength(0)
  })
})

describe("L119 — e-mail « prochain rendez-vous » (sendNextBookingOfferEmail)", () => {
  const texts = { subject: (b: string) => `Chez ${b}`, heading: "Un nouveau rendez-vous ?", body: (c: string) => `Bonjour ${c}, à bientôt.`, button: "Réserver" }

  it("utilise le gabarit commun, uniquement avec l'identité du tenant A, et garde le lien de désinscription", async () => {
    const { sendNextBookingOfferEmail } = await import("@/lib/email/notifications")
    const res = await sendNextBookingOfferEmail(10, { optOutUrl: "https://detailflow.fr/stop?t=1", texts })
    expect(res.state).toBe("sent")
    expect(sent).toHaveLength(1)
    expectOnlyTenantA(sent[0].html)
    expect(sent[0].html).toContain("Envoyé avec DetailFlow")
    expect(sent[0].html).toContain("https://detailflow.fr/stop?t=1")
    expect(sent[0].replyTo).toBe("alpha@a.fr")
  })
})
