import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import {
  buildRenewalReminderEmail,
  isWithinRenewalReminderWindow,
  processYearlyRenewalReminders,
  renewalReminderEventId,
  type RenewalReminderCandidate,
  type RenewalReminderDeps,
} from "@/lib/billing/renewal-reminder"
import { listAllInYearlyPriceIds, resolveAllInYearlyAmountForPriceId } from "@/lib/billing/config"
import { formatPriceCents } from "@/lib/pricing/plans"

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date("2026-12-06T08:00:00Z")
const ENV = {
  STRIPE_PRICE_ALL_IN_MONTHLY: "price_month_39",
  STRIPE_PRICE_ALL_IN_YEARLY: "price_year_390",
  STRIPE_PRICE_ALL_IN_MONTHLY_49: "price_month_49",
  STRIPE_PRICE_ALL_IN_YEARLY_490: "price_year_490",
}
const END = new Date(NOW.getTime() + 10 * DAY)

function candidate(over: Partial<RenewalReminderCandidate> = {}): RenewalReminderCandidate {
  return {
    companyId: 1,
    email: "pro@example.fr",
    stripeSubscriptionId: "sub_A",
    stripeCustomerId: "cus_A",
    subscriptionPriceId: "price_year_390",
    currentPeriodEnd: END,
    ...over,
  }
}

function subscription(over: Record<string, unknown> = {}, priceId = "price_year_390", end = END) {
  return {
    id: "sub_A",
    customer: "cus_A",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    metadata: { app: "detailflow", billing_type: "subscription", company_id: "1", license_plan: "ENTERPRISE" },
    items: { data: [{ price: { id: priceId }, current_period_end: Math.floor(end.getTime() / 1000) }] },
    ...over,
  }
}

function setup(cands: RenewalReminderCandidate[], sub: unknown = subscription(), sendOk = true) {
  const sent = new Set<string>()
  const retrieve = vi.fn(async () => sub as never)
  const sendEmail = vi.fn(async () => ({ ok: sendOk }))
  const deps: RenewalReminderDeps = {
    listCandidates: async () => cands,
    stripe: { subscriptions: { retrieve } },
    isSent: async (id) => sent.has(id),
    markSent: async (id) => void sent.add(id),
    sendEmail,
    env: ENV,
    now: () => NOW,
  }
  return { deps, retrieve, sendEmail, sent }
}

describe("L101 — fenêtre de 15 jours", () => {
  it("bornes", () => {
    expect(isWithinRenewalReminderWindow(new Date(NOW.getTime() + 15 * DAY), NOW)).toBe(true)
    expect(isWithinRenewalReminderWindow(new Date(NOW.getTime() + 15 * DAY + 1), NOW)).toBe(false)
    expect(isWithinRenewalReminderWindow(new Date(NOW.getTime() + 1), NOW)).toBe(true)
    expect(isWithinRenewalReminderWindow(NOW, NOW)).toBe(false)
    expect(isWithinRenewalReminderWindow(new Date(NOW.getTime() - DAY), NOW)).toBe(false)
  })
})

describe("L101 — montants de l'offre unique", () => {
  it("390 € et 490 € ; mensuel, inconnu, vide : null", () => {
    expect(resolveAllInYearlyAmountForPriceId("price_year_390", ENV)).toBe(39000)
    expect(resolveAllInYearlyAmountForPriceId("price_year_490", ENV)).toBe(49000)
    expect(resolveAllInYearlyAmountForPriceId("price_month_39", ENV)).toBeNull()
    expect(resolveAllInYearlyAmountForPriceId("price_x", ENV)).toBeNull()
    expect(resolveAllInYearlyAmountForPriceId("", ENV)).toBeNull()
    expect(resolveAllInYearlyAmountForPriceId(null, ENV)).toBeNull()
    expect(listAllInYearlyPriceIds(ENV).sort()).toEqual(["price_year_390", "price_year_490"])
    expect(listAllInYearlyPriceIds({})).toEqual([])
  })
})

describe("L101 — envoi du rappel", () => {
  it("e-mail complet, 390 €, sans mention HT/TTC, signé L'équipe DetailFlow", async () => {
    const { deps, sendEmail } = setup([candidate()])
    const r = await processYearlyRenewalReminders(deps)
    expect(r).toEqual({ candidates: 1, sent: 1, skipped: 0, failed: 0 })
    const date = END.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })
    expect(sendEmail).toHaveBeenCalledWith({
      to: "pro@example.fr",
      subject: `Votre abonnement DetailFlow annuel se renouvelle le ${date}`,
      html: [
        "<p>Bonjour,</p>",
        `<p>Votre abonnement DetailFlow sera renouvelé le ${date} pour un an, au prix de ${formatPriceCents(39000)}.</p>`,
        "<p>Vous pouvez le gérer ou le résilier avant cette date depuis « Mon abonnement ».</p>",
        "<p>L&apos;équipe DetailFlow</p>",
      ].join("\n"),
    })
    expect(formatPriceCents(39000)).toMatch(/390/)
    const sentMail = (sendEmail.mock.calls[0] as unknown as [{ html: string; subject: string }])[0]
    expect(sentMail.html).not.toMatch(/Claude|\bIA\b|agent|\bHT\b|TTC/i)
    expect(sentMail.subject).not.toMatch(/Claude|\bIA\b|agent/i)
  })

  it("490 € pour le Price du tarif L138", async () => {
    const { deps, sendEmail } = setup([candidate({ subscriptionPriceId: "price_year_490" })], subscription({}, "price_year_490"))
    await processYearlyRenewalReminders(deps)
    expect((sendEmail.mock.calls[0] as unknown as [{ html: string }])[0].html).toContain(formatPriceCents(49000))
  })

  it("buildRenewalReminderEmail reflète le montant", () => {
    expect(buildRenewalReminderEmail({ renewalDate: END, yearlyPriceCents: 49000 }).html).toContain(formatPriceCents(49000))
  })

  it.each([
    ["mensuel", candidate({ subscriptionPriceId: "price_month_39" }), subscription()],
    ["Price inconnu", candidate({ subscriptionPriceId: "price_zzz" }), subscription()],
    ["Price Stripe inconnu", candidate(), subscription({}, "price_zzz")],
    ["résilié", candidate(), subscription({ cancel_at_period_end: true })],
    ["fin programmée", candidate(), subscription({ cancel_at: 1900000000 })],
    ["essai", candidate(), subscription({ status: "trialing" })],
    ["impayé", candidate(), subscription({ status: "past_due" })],
    ["e-mail invalide", candidate({ email: "pas-un-email" }), subscription()],
    ["e-mail absent", candidate({ email: null }), subscription()],
    ["échéance passée", candidate({ currentPeriodEnd: new Date(NOW.getTime() - DAY) }), subscription()],
    ["échéance lointaine", candidate({ currentPeriodEnd: new Date(NOW.getTime() + 40 * DAY) }), subscription()],
    ["échéance Stripe lointaine", candidate(), subscription({}, "price_year_390", new Date(NOW.getTime() + 40 * DAY))],
  ])("aucun envoi : %s", async (_n, cand, sub) => {
    const { deps, sendEmail } = setup([cand], sub)
    const r = await processYearlyRenewalReminders(deps)
    expect(sendEmail).not.toHaveBeenCalled()
    expect(r.sent).toBe(0)
  })

  it.each([
    ["modification en attente (pending_update)", { pending_update: { expires_at: 1900000000 } }],
    ["échéancier (schedule en identifiant)", { schedule: "sub_sched_1" }],
    ["échéancier (schedule en objet)", { schedule: { id: "sub_sched_1" } }],
    ["remise (discounts)", { discounts: ["di_1"] }],
    ["remise (discount)", { discount: { id: "di_1" } }],
  ])("aucun envoi, date ou montant non sûrs : %s", async (_n, over) => {
    const { deps, sendEmail, sent } = setup([candidate()], subscription(over))
    const r = await processYearlyRenewalReminders(deps)
    expect(sendEmail).not.toHaveBeenCalled()
    expect(sent.size).toBe(0)
    expect(r).toEqual({ candidates: 1, sent: 0, skipped: 1, failed: 0 })
  })

  it("envoi normal quand pending_update, schedule et remises sont vides", async () => {
    const empty = subscription({ pending_update: null, schedule: null, discounts: [], discount: null })
    const { deps, sendEmail } = setup([candidate()], empty)
    await processYearlyRenewalReminders(deps)
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })

  it("tenant B : métadonnées ou client Stripe d'un autre tenant, aucun envoi chez A", async () => {
    const other = subscription({
      metadata: { app: "detailflow", billing_type: "subscription", company_id: "2", license_plan: "ENTERPRISE" },
    })
    const a = setup([candidate()], other)
    await processYearlyRenewalReminders(a.deps)
    expect(a.sendEmail).not.toHaveBeenCalled()
    const b = setup([candidate()], subscription({ customer: "cus_B" }))
    await processYearlyRenewalReminders(b.deps)
    expect(b.sendEmail).not.toHaveBeenCalled()
    const c = setup([candidate()], subscription({ id: "sub_B" }))
    await processYearlyRenewalReminders(c.deps)
    expect(c.sendEmail).not.toHaveBeenCalled()
  })

  it("une seule fois par échéance", async () => {
    const { deps, sendEmail, sent } = setup([candidate()])
    await processYearlyRenewalReminders(deps)
    await processYearlyRenewalReminders(deps)
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sent.has(renewalReminderEventId(1, "sub_A", END))).toBe(true)
  })

  it("envoi échoué : non marqué, réessayé", async () => {
    const { deps, sendEmail, sent } = setup([candidate()], subscription(), false)
    const r = await processYearlyRenewalReminders(deps)
    expect(r.failed).toBe(1)
    expect(sent.size).toBe(0)
    await processYearlyRenewalReminders(deps)
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })

  it("une erreur sur un tenant n'arrête pas les autres ; Stripe en lecture seule", async () => {
    const good = subscription({ id: "sub_C", customer: "cus_C", metadata: { app: "detailflow", billing_type: "subscription", company_id: "3", license_plan: "ENTERPRISE" } })
    const { deps, sendEmail } = setup([
      candidate({ stripeSubscriptionId: "sub_boom" }),
      candidate({ companyId: 3, stripeSubscriptionId: "sub_C", stripeCustomerId: "cus_C", email: "c@example.fr" }),
    ])
    const stripe = {
      subscriptions: {
        retrieve: vi.fn(async (id: string) => {
          if (id === "sub_boom") throw new Error("boom")
          return good as never
        }),
      },
    }
    const r = await processYearlyRenewalReminders({ ...deps, stripe })
    expect(r).toMatchObject({ failed: 1, sent: 1 })
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(Object.keys(stripe.subscriptions)).toEqual(["retrieve"])
  })
})

describe("L101 — conditions", () => {
  it("article 4 : règle de résiliation de l'annuel, accès jusqu'à la fin de période", () => {
    const src = readFileSync("components/legal/conditions-content.tsx", "utf8").replace(/\s+/g, " ")
    expect(src).toContain("En cas de résiliation d&apos;un abonnement annuel en cours d&apos;année, aucun remboursement au prorata n&apos;est effectué ; l&apos;accès reste ouvert jusqu&apos;à la fin de la période payée.")
  })
})

describe("L101 — résiliation programmée : accès conservé jusqu'à la fin de période", () => {
  it("abonnement annuel actif résilié en fin de période : droits du plan conservés, échéance gardée, pas de fin effective", async () => {
    const { buildSubscriptionStatePatch } = await import("@/lib/billing/subscription-core")
    const sub = subscription({ cancel_at_period_end: true })
    const patch = buildSubscriptionStatePatch(sub as never, ENV, NOW)
    expect(patch.terminal).toBe(false)
    expect(patch.licensePlan).not.toBe("FREE")
    expect(patch.cancelAtPeriodEnd).toBe(true)
    expect(patch.currentPeriodEnd).toEqual(new Date(Math.floor(END.getTime() / 1000) * 1000))
    expect(patch.endedAt).toBeNull()
  })

  it("résolveur d'accès : mêmes droits effectifs qu'un abonnement actif non résilié, avant la fin de période", async () => {
    const { buildSubscriptionStatePatch } = await import("@/lib/billing/subscription-core")
    const { resolveEntitlements } = await import("@/lib/licensing/resolver")
    const active = buildSubscriptionStatePatch(subscription({}) as never, ENV, NOW)
    const cancelled = buildSubscriptionStatePatch(subscription({ cancel_at_period_end: true }) as never, ENV, NOW)
    expect(NOW.getTime()).toBeLessThan(cancelled.currentPeriodEnd!.getTime())
    const view = (plan: typeof active.licensePlan) =>
      resolveEntitlements({ plan: plan as never, generation: null, overrides: [] }, NOW)
    const effective = (v: ReturnType<typeof view>) => v.features.filter((f) => f.effective).map((f) => f.key)
    expect(effective(view(cancelled.licensePlan)).length).toBeGreaterThan(0)
    expect(effective(view(cancelled.licensePlan))).toEqual(effective(view(active.licensePlan)))
    expect(view(cancelled.licensePlan).limits).toEqual(view(active.licensePlan).limits)
  })

  it("seule la fin effective (canceled) retire l'accès", async () => {
    const { buildSubscriptionStatePatch } = await import("@/lib/billing/subscription-core")
    const patch = buildSubscriptionStatePatch(subscription({ status: "canceled" }) as never, ENV, NOW)
    expect(patch.terminal).toBe(true)
    expect(patch.licensePlan).toBe("FREE")
  })
})
