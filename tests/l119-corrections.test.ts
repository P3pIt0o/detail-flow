import { describe, it, expect } from "vitest"
import {
  clientConfirmationEmail,
  statusConfirmedEmail,
  statusCompletedEmail,
  bookingUpdatedEmail,
  reminderEmail,
  paymentReceivedClientEmail,
  invoiceEmail,
  refundConfirmationClientEmail,
  type BookingEmailData,
} from "@/lib/email/templates"
import { clientEmailLayout } from "@/lib/email/client-layout"
import { renderCustomerSubscriptionEmail } from "@/lib/customer-subscriptions/emails"
import { renderPaymentLinkEmail } from "@/lib/customer-subscriptions/payment-link"

const LOGO = "https://www.detailflow.fr/api/company-logo?company=atelier-alpha"

const A: BookingEmailData = {
  reference: "RES-A-001",
  customerName: "Christine",
  date: "2026-11-28",
  startTime: "10:00",
  endTime: "11:30",
  totalDurationMin: 90,
  address: "243 rue Exemple",
  items: [
    { serviceName: "Lavage intérieur et extérieur", vehicleTypeName: "Compacte", priceCents: 5300, vehicleBrand: "Volkswagen", vehicleModel: "Golf" },
  ],
  servicesCents: 5300,
  optionsCents: 500,
  travelFeeCents: 500,
  totalCents: 6300,
  depositCents: 2000,
  depositMethods: "virement",
  depositInstructions: "IBAN sur demande",
  businessName: "Atelier Alpha",
  businessEmail: "contact@alpha.fr",
  businessPhone: "06 11 11 11 11",
  logoUrl: LOGO,
  manageUrl: "https://www.detailflow.fr/reservation/gerer/tokA?tenant=atelier-alpha",
  newBookingUrl: "https://www.detailflow.fr/reservation?tenant=atelier-alpha",
}

const count = (s: string, needle: string) => s.split(needle).length - 1

describe("L119 correctifs boucle 2 — remboursement et rappel à l'atelier", () => {
  it("l'e-mail de remboursement ne propose pas « Reprendre rendez-vous »", () => {
    const { html } = refundConfirmationClientEmail(A, { amountCents: 2000, fullyRefunded: true })
    expect(html).not.toContain("Reprendre rendez-vous")
  })

  it("le rappel ne demande de préparer l'accès au véhicule que pour une intervention sur place", () => {
    expect(reminderEmail({ ...A, atWorkshop: false }).html).toContain("préparer l&#39;accès au véhicule")
    expect(reminderEmail({ ...A, atWorkshop: true }).html).not.toContain("préparer l&#39;accès au véhicule")
  })

  it("les autres e-mails de réservation gardent « Reprendre rendez-vous »", () => {
    expect(statusConfirmedEmail(A).html).toContain("Reprendre rendez-vous")
  })
})

describe("L119 correctifs — « Acompte demandé » seulement à la confirmation", () => {
  it("absent du rappel, confirmé, terminé, modifié et paiement reçu", () => {
    const mails = {
      reminder: reminderEmail(A),
      confirmed: statusConfirmedEmail(A),
      completed: statusCompletedEmail(A),
      updated: bookingUpdatedEmail(A),
      paymentDeposit: paymentReceivedClientEmail(A, { amountCents: 2000, isDeposit: true, remainingCents: 4300 }),
    }
    for (const [name, m] of Object.entries(mails)) expect(m.html, name).not.toContain("Acompte demandé")
  })

  it("confirmation : une seule mention « Acompte demandé » (pastille)", () => {
    expect(count(clientConfirmationEmail(A).html, "Acompte demandé")).toBe(1)
  })
})

describe("L119 correctifs — abonnements : logo et téléphone du detailer", () => {
  it("e-mail d'abonnement client : logo et téléphone s'ils sont fournis", () => {
    const html = renderCustomerSubscriptionEmail("request_rejected", {
      businessName: "Atelier Alpha",
      customerName: "Jean",
      replyEmail: "contact@alpha.fr",
      logoUrl: LOGO,
      businessPhone: "06 11 11 11 11",
    }).html
    expect(html).toContain(`src="${LOGO}"`)
    expect(html).toContain("06 11 11 11 11")
  })

  it("e-mail pro d'abonnement : jamais le logo ni le gabarit client", () => {
    const html = renderCustomerSubscriptionEmail("payment_failed_pro", { businessName: "A", logoUrl: LOGO, businessPhone: "06", payload: { amountCents: 1 } }).html
    expect(html).not.toContain(LOGO)
  })

  it("lien de paiement : logo et téléphone s'ils sont fournis", () => {
    const html = renderPaymentLinkEmail({
      customerName: "Jean",
      businessName: "Atelier Alpha",
      planName: "Entretien",
      priceLabel: "39,00 €",
      intervalLabel: "par mois",
      url: "https://www.detailflow.fr/abonnement-entretien/TOKEN?tenant=atelier-alpha",
      replyEmail: "contact@alpha.fr",
      logoUrl: LOGO,
      businessPhone: "06 11 11 11 11",
    }).html
    expect(html).toContain(`src="${LOGO}"`)
    expect(html).toContain("06 11 11 11 11")
  })
})

describe("L119 correctifs — facture et avoir", () => {
  const base = { customerName: "C", invoiceNumber: "FAC-1", totalCents: 6300, balanceCents: 0, businessName: "Alpha" }

  it("phrase de pièce jointe non doublée (texte par défaut)", () => {
    const html = invoiceEmail(base).html
    expect(html).toContain("ci-joint")
    expect(html).not.toContain("est jointe à cet e-mail")
  })

  it("texte personnalisé : la mention de la pièce jointe PDF reste présente", () => {
    expect(invoiceEmail({ ...base, customBody: "Merci {{client}}" }).html).toContain("jointe à cet e-mail (PDF)")
  })

  it("avoir : pas de bouton « Reprendre rendez-vous »", () => {
    const html = invoiceEmail({ ...base, isCreditNote: true, newBookingUrl: "https://www.detailflow.fr/reservation?tenant=alpha" }).html
    expect(html).not.toContain("Reprendre rendez-vous")
  })
})

describe("L119 correctifs — plusieurs véhicules", () => {
  const two: BookingEmailData = {
    ...A,
    items: [
      A.items[0],
      { serviceName: "Lavage", vehicleTypeName: "SUV", priceCents: 1000, vehicleBrand: "Peugeot", vehicleModel: "3008" },
    ],
  }
  it("« Vos véhicules » au pluriel, jamais seulement le premier modèle", () => {
    const done = statusCompletedEmail(two).html
    expect(done).toContain("Vos véhicules sont nickel")
    expect(done).not.toContain("Votre Golf")
    expect(reminderEmail(two).html).toContain("pour vos véhicules")
    expect(statusConfirmedEmail(two).html).toContain("pour vos véhicules")
  })
  it("un seul véhicule : inchangé", () => {
    expect(statusCompletedEmail(A).html).toContain("Votre Golf est nickel")
  })
})

describe("L119 correctifs — adresse de réponse valide uniquement", () => {
  it("adresse invalide : pas de « Répondez à cet e-mail »", () => {
    const bad = clientEmailLayout({ identity: { businessName: "A", replyEmail: "pas-une-adresse" }, title: "T" })
    expect(bad).not.toContain("Répondez à cet e-mail")
    const ok = clientEmailLayout({ identity: { businessName: "A", replyEmail: "contact@alpha.fr" }, title: "T" })
    expect(ok).toContain("Répondez à cet e-mail")
  })
})
