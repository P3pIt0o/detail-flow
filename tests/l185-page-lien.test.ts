/**
 * L185 — page lien et FAQ du site : elles suivent le choix unique d'acompte,
 * plus les anciennes cases à cocher.
 */
import { describe, expect, it } from "vitest"

import { linkPracticalInfo } from "@/lib/booking-link/view"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"

const base = {
  mobile: false,
  city: null,
  maxDistanceKm: null,
  hours: [],
  paymentPlan: "offline_deposit" as const,
  // Anciennes cases, à ne plus lire dès qu'un choix est enregistré.
  depositMethods: "cash,card_onsite",
}

describe("L185 page lien : ligne d'acompte", () => {
  it("virement sans Wero", () => {
    expect(linkPracticalInfo({ ...base, depositMode: "transfer", depositWero: "" })).toEqual([
      { label: "Acompte", lines: ["Virement bancaire"] },
    ])
  })

  it("virement avec Wero : le numéro n'est pas publié", () => {
    expect(linkPracticalInfo({ ...base, depositMode: "transfer", depositWero: "0470 12 34 56" })).toEqual([
      { label: "Acompte", lines: ["Virement bancaire, Wero"] },
    ])
  })

  it("virement : aucun paiement en ligne annoncé", () => {
    for (const paymentPlan of ["online_deposit", "online_full", "choice"] as const) {
      expect(linkPracticalInfo({ ...base, paymentPlan, depositMode: "transfer" })).toEqual([
        { label: "Acompte", lines: ["Virement bancaire"] },
      ])
    }
  })

  it("pas d'acompte : ni ligne d'acompte, ni acompte en ligne", () => {
    for (const paymentPlan of ["offline_deposit", "online_deposit", "choice", "on_site"] as const) {
      expect(linkPracticalInfo({ ...base, paymentPlan, depositMode: "none" })).toEqual([])
    }
  })

  it("pas d'acompte avec paiement intégral : il reste affiché", () => {
    expect(linkPracticalInfo({ ...base, paymentPlan: "online_full", depositMode: "none" })).toEqual([
      { label: "Paiement en ligne", lines: ["Règlement complet à la réservation"] },
    ])
  })

  it("par carte : comme avant", () => {
    expect(linkPracticalInfo({ ...base, paymentPlan: "online_deposit", depositMode: "card" })).toEqual([
      { label: "Paiement en ligne", lines: ["Acompte à la réservation"] },
    ])
  })

  it("par carte sans encaissement possible : les anciennes cases ne reviennent pas", () => {
    expect(linkPracticalInfo({ ...base, depositMethods: "transfer,wero", depositMode: "card" })).toEqual([])
  })

  it("aucun choix enregistré : les anciennes cases restent lues", () => {
    expect(linkPracticalInfo({ ...base, depositMethods: "transfer,wero", depositMode: null })).toEqual([
      { label: "Acompte", lines: ["Virement bancaire (IBAN), Wero"] },
    ])
  })
})

describe("L185 FAQ du site", () => {
  it("ne promet plus « vos propres modalités » et annonce le virement ou Wero", () => {
    const answer = getLandingFaq(new Date()).find((f) => f.q === "Puis-je demander un acompte ?")?.a ?? ""
    expect(answer).not.toContain("vos propres modalités")
    expect(answer).not.toContain("Stripe")
    expect(answer).toContain("par virement ou Wero")
  })
})
