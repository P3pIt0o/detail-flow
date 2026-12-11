import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { randomBytes } from "node:crypto"
import {
  GIFT_CARD_GENERIC_ERROR,
  GIFT_CODE_ALPHABET,
  GIFT_CUSTOM_MAX_CENTS,
  GIFT_CUSTOM_MIN_CENTS,
  buildGiftPurchaseIdempotencyKey,
  computeCoverage,
  computeExpiry,
  computeOnSiteCoverage,
  computeRemainingCents,
  generateGiftCode,
  isExpired,
  isUsableCard,
  normalizeGiftCode,
  sanitizeGiftCardSettings,
  validatePurchaseAmount,
} from "@/lib/gift-cards/logic"

const read = (f: string) => readFileSync(resolve(process.cwd(), f), "utf8")
const settings = { enabled: true, fixedAmountsCents: [5000, 10000, 15000], allowCustom: true }

describe("L74 — code de carte", () => {
  it("format CADEAU-XXXX-XXXX, alphabet sans caractères ambigus", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateGiftCode((n) => randomBytes(n))
      expect(code).toMatch(/^CADEAU-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
      expect(code.slice(7)).not.toMatch(/[01OIL]/)
      expect(normalizeGiftCode(code)).toBe(code)
    }
    for (const c of "01OIL") expect(GIFT_CODE_ALPHABET).not.toContain(c)
  })

  it("unicité statistique (collision gérée par réessai côté base)", () => {
    const seen = new Set<string>()
    for (let i = 0; i < 2000; i++) seen.add(generateGiftCode((n) => randomBytes(n)))
    expect(seen.size).toBe(2000)
  })

  it("tirage sans biais : octets hors plage rejetés", () => {
    // Octets 0xFF (≥ limite) ignorés, puis octets valides.
    let call = 0
    const code = generateGiftCode((n) => {
      call++
      return call === 1 ? new Uint8Array(n).fill(255) : new Uint8Array(n).map((_, i) => i)
    })
    expect(code).toMatch(/^CADEAU-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(call).toBeGreaterThan(1)
  })

  it("normalisation tolérante (casse, espaces) mais stricte sur le format", () => {
    expect(normalizeGiftCode("cadeau abcd 2345")).toBe("CADEAU-ABCD-2345")
    expect(normalizeGiftCode("CADEAU-ABCD-234")).toBeNull()
    expect(normalizeGiftCode("CADEAU-ABCD-23O5")).toBeNull()
    expect(normalizeGiftCode("XXXX-ABCD-2345")).toBeNull()
    expect(normalizeGiftCode(42)).toBeNull()
  })
})

describe("L74 — expiration, usage, solde", () => {
  const t0 = new Date("2026-11-25T10:00:00Z")
  it("expire à 12 mois pile (borne incluse)", () => {
    const exp = computeExpiry(t0)
    expect(exp.toISOString()).toBe("2027-11-25T10:00:00.000Z")
    expect(isExpired(exp, new Date(exp.getTime() - 1))).toBe(false)
    expect(isExpired(exp, exp)).toBe(true)
  })

  it("carte désactivée, expirée ou vide refusée", () => {
    const exp = computeExpiry(t0)
    expect(isUsableCard({ status: "active", balanceCents: 100, expiresAt: exp }, t0)).toBe(true)
    expect(isUsableCard({ status: "disabled", balanceCents: 100, expiresAt: exp }, t0)).toBe(false)
    expect(isUsableCard({ status: "active", balanceCents: 0, expiresAt: exp }, t0)).toBe(false)
    expect(isUsableCard({ status: "active", balanceCents: 100, expiresAt: exp }, exp)).toBe(false)
  })

  it("couverture partielle et totale, solde jamais négatif", () => {
    expect(computeCoverage({ balanceCents: 5000, amountDueCents: 12000 })).toEqual({
      ok: true,
      coveredCents: 5000,
      stripeCents: 7000,
      fullyCovered: false,
    })
    expect(computeCoverage({ balanceCents: 15000, amountDueCents: 12000 })).toEqual({
      ok: true,
      coveredCents: 12000,
      stripeCents: 0,
      fullyCovered: true,
    })
    expect(computeCoverage({ balanceCents: 0, amountDueCents: 100 }).ok).toBe(false)
    expect(computeCoverage({ balanceCents: -5, amountDueCents: 100 }).ok).toBe(false)
  })

  it("D4 : reste en ligne de 1 à 49 centimes = carte déduite, rien en ligne, reste sur place", () => {
    for (const balanceCents of [11999, 11990, 11951]) {
      expect(computeCoverage({ balanceCents, amountDueCents: 12000 })).toEqual({
        ok: true,
        coveredCents: balanceCents,
        stripeCents: 0,
        fullyCovered: true,
      })
    }
    // Reste de 50 centimes : payé en ligne.
    expect(computeCoverage({ balanceCents: 11950, amountDueCents: 12000 })).toEqual({
      ok: true,
      coveredCents: 11950,
      stripeCents: 50,
      fullyCovered: false,
    })
    // Reste sur place = total − carte (1 à 49 c compris).
    expect(computeRemainingCents({ totalCents: 12000, onlineCents: 0, giftCents: 11951 })).toBe(49)
  })

  it("D4 : restes explicites de 1, 49 et 50 centimes", () => {
    expect(computeCoverage({ balanceCents: 11999, amountDueCents: 12000 })).toMatchObject({ coveredCents: 11999, stripeCents: 0 })
    expect(computeRemainingCents({ totalCents: 12000, onlineCents: 0, giftCents: 11999 })).toBe(1)
    expect(computeCoverage({ balanceCents: 11951, amountDueCents: 12000 })).toMatchObject({ coveredCents: 11951, stripeCents: 0 })
    expect(computeRemainingCents({ totalCents: 12000, onlineCents: 0, giftCents: 11951 })).toBe(49)
    expect(computeCoverage({ balanceCents: 11950, amountDueCents: 12000 })).toMatchObject({ coveredCents: 11950, stripeCents: 50 })
    expect(computeRemainingCents({ totalCents: 12000, onlineCents: 50, giftCents: 11950 })).toBe(0)
  })

  it("D4 : montant dû en ligne sous 0,50 € = carte déduite du total, rien en ligne, reste sur place", () => {
    // Acompte de 30 c sur 120 € : aucun Stripe, la carte (50 €) est déduite, 70 € sur place.
    const partial = computeOnSiteCoverage({ balanceCents: 5000, totalCents: 12000 })
    expect(partial).toEqual({ ok: true, coveredCents: 5000, stripeCents: 0, fullyCovered: true })
    expect(computeRemainingCents({ totalCents: 12000, onlineCents: 0, giftCents: 5000 })).toBe(7000)
    // Carte plus grosse que le total : jamais plus que le total.
    expect(computeOnSiteCoverage({ balanceCents: 20000, totalCents: 12000 })).toMatchObject({ coveredCents: 12000, stripeCents: 0 })
    // Montant dû de 1 et 49 c sans carte suffisante : toujours rien en ligne.
    expect(computeOnSiteCoverage({ balanceCents: 1, totalCents: 49 })).toMatchObject({ coveredCents: 1, stripeCents: 0 })
    expect(computeOnSiteCoverage({ balanceCents: 0, totalCents: 49 }).ok).toBe(false)
    expect(computeOnSiteCoverage({ balanceCents: 100, totalCents: 0 }).ok).toBe(false)
  })
})

describe("L74 — montants et réglages", () => {
  it("fixes uniquement ceux configurés, libre 20–500 €, centimes entiers", () => {
    expect(validatePurchaseAmount(settings, 10000).ok).toBe(true)
    expect(validatePurchaseAmount(settings, 7500).ok).toBe(true) // libre
    expect(validatePurchaseAmount(settings, GIFT_CUSTOM_MIN_CENTS - 1).ok).toBe(false)
    expect(validatePurchaseAmount(settings, GIFT_CUSTOM_MAX_CENTS + 1).ok).toBe(false)
    expect(validatePurchaseAmount(settings, 50.5).ok).toBe(false)
    expect(validatePurchaseAmount(settings, "5000").ok).toBe(false)
    expect(validatePurchaseAmount(settings, -5000).ok).toBe(false)
    const noCustom = { ...settings, allowCustom: false }
    expect(validatePurchaseAmount(noCustom, 7500).ok).toBe(false)
    expect(validatePurchaseAmount(noCustom, 5000).ok).toBe(true)
  })

  it("réglages venant du navigateur nettoyés", () => {
    const ok = sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [10000, 5000, 5000], allowCustom: false })
    expect(ok).toEqual({ ok: true, value: { enabled: true, fixedAmountsCents: [5000, 10000], allowCustom: false } })
    expect(sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [100], allowCustom: true }).ok).toBe(false)
    expect(sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [], allowCustom: false }).ok).toBe(false)
    expect(sanitizeGiftCardSettings({ enabled: "yes", fixedAmountsCents: [5000], allowCustom: true })).toMatchObject({
      ok: true,
      value: { enabled: false },
    })
  })

  it("achat : clé d'idempotence Stripe liée à l'entreprise et à l'achat, aucune commission", () => {
    expect(buildGiftPurchaseIdempotencyKey({ companyId: 3, purchaseId: 9 })).toBe("df-gift-purchase-3-9")
    expect(buildGiftPurchaseIdempotencyKey({ companyId: 4, purchaseId: 9 })).not.toBe("df-gift-purchase-3-9")
    const ledgerLogic = read("lib/payments/platform-fee-ledger-logic.ts")
    expect(ledgerLogic).not.toMatch(/buildGiftPurchaseAttemptKey|buildGiftCheckoutIdempotencyKey/)
    const checkout = read("lib/gift-cards/checkout.ts")
    expect(checkout).not.toMatch(/reservePlatformFee|consumePlatformFeeReservation|getDefaultPlatformFeeBps/)
    expect(checkout).toMatch(/applicationFeeCents: 0/)
  })
})

describe("L74 — sources : webhook, tenant, droits", () => {
  const checkout = read("lib/gift-cards/checkout.ts")
  const queries = read("lib/gift-cards/queries.ts")
  const webhook = read("app/api/payments/webhook/route.ts")

  it("la carte n'est créée qu'après payment_status = paid, avec contrôle de event.account", () => {
    expect(checkout).toMatch(/payment_status !== "paid"/)
    expect(checkout).not.toMatch(/eventAccount && eventAccount !== tenantAccountId/)
    expect(checkout).toMatch(/eventAccount !== tenantAccountId/)
    expect(checkout.indexOf("getStripeAccountIdForCompany")).toBeLessThan(checkout.indexOf("fulfillGiftCardPurchase({"))
    // jamais de création de carte dans l'action d'achat
    expect(checkout.slice(0, checkout.indexOf("export async function processGiftCardCheckoutPaid"))).not.toMatch(
      /fulfillGiftCardPurchase\(\{/,
    )
  })

  it("webhook rejoué : achat verrouillé, une seule carte, un seul e-mail", () => {
    expect(queries).toMatch(/FOR UPDATE/)
    expect(queries).toMatch(/p\.status === "paid" && p\.cardId != null/)
    expect(queries).toMatch(/outcome: "already"/)
    expect(read("lib/gift-cards/email.ts")).toMatch(/claimGiftEmail/)
    expect(queries).toMatch(/NOT IN \('sent', 'sending', 'invalid'\)/)
    expect(read("scripts/gift-cards-migration.sql")).toMatch(/gift_cards_purchase_key/)
  })

  it("le montant Stripe doit égaler celui de l'achat relu en base", () => {
    expect(queries).toMatch(/amountTotalCents !== Number\(p\.amountCents\)/)
  })

  it("la branche carte cadeau du webhook est prioritaire et le flux réservation reste inchangé", () => {
    const completed = webhook.indexOf('case "checkout.session.completed"')
    const gift = webhook.indexOf("isGiftCardSession(session)", completed)
    const booking = webhook.indexOf("settlePaymentPaid({", completed)
    expect(gift).toBeGreaterThan(completed)
    expect(gift).toBeLessThan(booking)
    expect(webhook).toMatch(/consumeRedemptionBySession/)
    expect(webhook).toMatch(/releaseRedemptionBySession/)
    expect(webhook).toMatch(/applyGiftPurchaseRefund/)
    expect(webhook).not.toMatch(/disableCardForRefundedPayment/)
  })

  it("toute requête de lib/gift-cards est bornée par companyId", () => {
    // Chaque SELECT/UPDATE/DELETE sur gift_card* mentionne "companyId" dans son bloc SQL.
    const blocks = queries.split("sql`").slice(1).map((b) => b.slice(0, b.indexOf("`")))
    const tenantTables = blocks.filter(
      (b) => /(FROM|UPDATE|INTO)\s+gift_card/i.test(b) && !/INSERT INTO/i.test(b) && !/FROM companies/i.test(b),
    )
    expect(tenantTables.length).toBeGreaterThan(10)
    for (const b of tenantTables) expect(b, b).toMatch(/companyId/)
  })

  it("tenant B : actions admin et pages publiques ne prennent jamais companyId du navigateur", () => {
    const adminActions = read("app/admin/(dashboard)/cartes-cadeaux/actions.ts")
    expect(adminActions).toMatch(/requireCompanyRole/)
    expect(adminActions).toMatch(/disableCard\(tenant\.id, cardId/)
    expect(adminActions).not.toMatch(/input\??\.companyId/)
    const pubActions = read("app/(site)/cartes-cadeaux/actions.ts")
    expect(pubActions).toMatch(/resolvePublicRequestTenant/)
    expect(pubActions).not.toMatch(/input\??\.companyId/)
    const card = read("app/(site)/cartes-cadeaux/carte/[code]/page.tsx")
    expect(card).toMatch(/getCardByCode\(tenant\.id/)
    expect(queries).toMatch(/WHERE "companyId" = \$\{companyId\} AND code = \$\{code\}/)
  })

  it("message d'erreur identique (inconnu / autre pro / expirée / désactivée)", () => {
    expect(GIFT_CARD_GENERIC_ERROR).toBe("Code non valide ou expiré")
    const hold = queries.slice(queries.indexOf("export async function holdGiftCard"))
    expect(hold.match(/GIFT_CARD_GENERIC_ERROR/g)!.length).toBeGreaterThanOrEqual(5)
  })

  it("solde : débit atomique gardé, hold libéré une seule fois, double usage refusé", () => {
    expect(queries).toMatch(/"balanceCents" >= \$\{cov\.coveredCents\}/)
    expect(queries).toMatch(/AND status = 'held'/)
    expect(queries).toMatch(/status = 'consumed' LIMIT 1/)
    expect(read("scripts/gift-cards-migration.sql")).toMatch(/gift_card_redemptions_active_key/)
    expect(read("scripts/gift-cards-migration.sql")).toMatch(/"balanceCents" >= 0 AND "balanceCents" <= "initialCents"/)
  })

  it("remboursement Stripe : borné au compte connecté, compté par identifiant de remboursement", () => {
    expect(queries).toMatch(/export async function applyGiftPurchaseRefund/)
    expect(queries).toMatch(/stripeAccountId" = \$\{input\.connectedAccountId\}/)
    expect(queries).toMatch(/SET status = 'disabled'|status = 'disabled'/)
  })

  it("D1 : droit « paiements en ligne » exigé ; aucun calcul de prix touché", () => {
    expect(checkout).toMatch(/canUseFeature\(companyId, "online_payments"\)/)
    expect(read("lib/booking/pricing.ts")).not.toMatch(/gift/i)
  })

  it("aucune mention IA / Claude / agent dans les textes visibles", () => {
    const files = [
      "lib/gift-cards/email.ts",
      "lib/gift-cards/logic.ts",
      "components/gift-cards/purchase-form.tsx",
      "components/gift-cards/printable-card.tsx",
      "components/booking/gift-card-field.tsx",
      "app/(site)/cartes-cadeaux/page.tsx",
      "app/(site)/cartes-cadeaux/merci/page.tsx",
    ]
    for (const f of files) expect(read(f), f).not.toMatch(/\b(Claude|IA|intelligence artificielle|agent)\b|\bAI\b/)
  })
})

describe("L74 — corrections de revue", () => {
  const q = read("lib/gift-cards/queries.ts")
  const pay = read("lib/payments/queries.ts")
  const gc = read("lib/gift-cards/checkout.ts")
  const wh = read("app/api/payments/webhook/route.ts")

  it("l'ancienne session Stripe est expirée AVANT de remplacer/retirer un hold", () => {
    expect(pay).toMatch(/checkout\.sessions\.expire\(/)
    const expireAt = pay.indexOf("await expireHeldGiftSessions(")
    const holdAt = pay.indexOf("await holdGiftCard(")
    const releaseAt = pay.indexOf("await releaseHeldRedemptionsForBooking(")
    expect(expireAt).toBeGreaterThan(0)
    expect(expireAt).toBeLessThan(holdAt)
    expect(expireAt).toBeLessThan(releaseAt)
    // session non expirable (payée / en cours) → refus, jamais de libération.
    expect(pay).toMatch(/s\.status !== "expired"\) return null/)
    expect(q).toMatch(/listHeldRedemptionSessions/)
  })

  it("paiement encaissé sans carte débitée / créée : alerte visible, pas de 200 silencieux", () => {
    expect(wh).toMatch(/\[ALERTE\] webhook: paiement encaissé, carte cadeau non débitée/)
    expect(gc).toMatch(/throw new Error\("gift_card_purchase_not_applied:"/)
  })

  it("achat de carte : event.account doit ÉGALER le compte du tenant (pas de compte absent)", () => {
    const paid = gc.slice(
      gc.indexOf("export async function processGiftCardCheckoutPaid"),
      gc.indexOf("export async function processGiftCardCheckoutExpired"),
    )
    expect(paid).toMatch(/eventAccount !== tenantAccountId/)
    expect(paid).not.toMatch(/eventAccount && eventAccount !== tenantAccountId/)
  })

  it("confirmation par carte : seulement une réservation en attente/confirmée, bornée au tenant", () => {
    expect(q).toMatch(/status IN \('pending_deposit', 'confirmed'\)/)
  })

  it("étape paiement : champ carte visible AVANT le paiement, sans étape intermédiaire", () => {
    const pc = read("components/booking/payment-checkout.tsx")
    const field = read("components/booking/gift-card-field.tsx")
    expect(pc).not.toMatch(/Continuer sans carte/)
    expect(field).not.toMatch(/Continuer sans carte|setOpen/)
    expect(pc.indexOf("<GiftCardField")).toBeLessThan(pc.indexOf('id="checkout"'))
  })

  it("récapitulatif aussi au choix acompte/total, et page retour avec total et payé en ligne", () => {
    expect(read("app/(site)/reservation/paiement/[bookingId]/page.tsx")).toMatch(/<ChoiceSummary/)
    const retour = read("app/(site)/reservation/paiement/[bookingId]/retour/page.tsx")
    expect(retour).toContain("Payé en ligne")
    expect(retour).toContain("formatPrice(info.totalCents)")
  })

  it("Paramètres : pas de lien cartes cadeaux pour les tunnels historiques", () => {
    expect(read("app/admin/(dashboard)/parametres/page.tsx")).toMatch(/usesLegacyBookingWizard\(tenant\.customSiteKey\)/)
  })
})
