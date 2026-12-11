import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

vi.mock("server-only", () => ({}))

import {
  clientConfirmationEmail,
  statusConfirmedEmail,
  statusCompletedEmail,
  statusCancelledEmail,
  bookingUpdatedEmail,
  reminderEmail,
  reviewRequestEmail,
  paymentReceivedClientEmail,
  paymentReceivedProEmail,
  refundConfirmationClientEmail,
  invoiceEmail,
  customRequestProposalEmail,
  proNotificationEmail,
  proReminderEmail,
  proCancellationEmail,
  type BookingEmailData,
} from "@/lib/email/templates"
import {
  clientEmailLayout,
  companyLogoEmailUrl,
  invoicePill,
  vehicleModelLabel,
  vehicleShortName,
} from "@/lib/email/client-layout"
import { htmlToPlainText } from "@/lib/email/plain-text"
import { renderCustomerSubscriptionEmail } from "@/lib/customer-subscriptions/emails"
import { renderPaymentLinkEmail } from "@/lib/customer-subscriptions/payment-link"
import { formatPrice, formatMoney } from "@/lib/format"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const LAYOUT_MARK = "Envoyé avec DetailFlow"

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
  logoUrl: "https://www.detailflow.fr/api/company-logo?company=atelier-alpha",
  manageUrl: "https://www.detailflow.fr/reservation/gerer/tokA?tenant=atelier-alpha",
  newBookingUrl: "https://www.detailflow.fr/reservation?tenant=atelier-alpha",
}

/** Coordonnées du tenant B : ne doivent JAMAIS apparaître dans un e-mail du tenant A. */
const B_MARKERS = ["Atelier Beta", "contact@beta.fr", "07 22 22 22 22", "atelier-beta"]

const noVehicle: BookingEmailData = {
  ...A,
  items: [{ serviceName: "Lavage", vehicleTypeName: "SUV", priceCents: 6300 }],
}

const clientMails = (b: BookingEmailData) => ({
  confirmation: clientConfirmationEmail(b),
  confirmed: statusConfirmedEmail(b),
  completed: statusCompletedEmail(b),
  cancelled: statusCancelledEmail(b),
  updated: bookingUpdatedEmail(b),
  reminder: reminderEmail(b),
  review: reviewRequestEmail(b, { reviewUrl: "https://g.page/r/alpha/review", optOutUrl: "https://www.detailflow.fr/api/notifications/review-opt-out?t=1" }),
  payment: paymentReceivedClientEmail(b, { amountCents: 6300, isDeposit: false }),
  refund: refundConfirmationClientEmail(b, { amountCents: 2000, fullyRefunded: false, remainingPaidCents: 4300 }),
})

describe("L119 — chaque e-mail client utilise le gabarit commun", () => {
  it("réservations : gabarit commun, aucun GroomFlow, plus de « ne pas répondre »", () => {
    for (const [name, mail] of Object.entries(clientMails(A))) {
      expect(mail.html, name).toContain(LAYOUT_MARK)
      expect(mail.html, name).toContain('class="df-card"')
      expect(mail.html, name).toContain("max-width:600px")
      expect(mail.html, name).toContain('name="color-scheme"')
      expect(mail.html, name).not.toMatch(/groomflow/i)
      expect(mail.html, name).not.toContain("merci de ne pas y répondre")
      expect(mail.html, name).toContain("Bonjour Christine,")
    }
  })

  it("facture, avoir et proposition de demande spéciale : gabarit commun", () => {
    const inv = invoiceEmail({ customerName: "Christine", invoiceNumber: "FAC-1", totalCents: 6300, balanceCents: 0, businessName: "Atelier Alpha" })
    const credit = invoiceEmail({ customerName: "Christine", invoiceNumber: "AVO-1", totalCents: 6300, balanceCents: 0, businessName: "Atelier Alpha", isCreditNote: true })
    const prop = customRequestProposalEmail({
      businessName: "Atelier Alpha",
      customerName: "Christine",
      proposalTitle: "Rénovation cuir",
      proposalPriceCents: 12000,
      proposalDurationMin: 120,
      acceptUrl: "https://www.detailflow.fr/demande/t?tenant=atelier-alpha&intent=accept",
      refuseUrl: "https://www.detailflow.fr/demande/t?tenant=atelier-alpha&intent=refuse",
    })
    for (const m of [inv, credit, prop]) {
      expect(m.html).toContain(LAYOUT_MARK)
      expect(m.html).not.toMatch(/groomflow/i)
    }
    expect(prop.html).toContain("Accepter la proposition")
    expect(prop.html).toContain("intent=refuse")
    expect(prop.html).toContain(formatPrice(12000))
  })

  it("e-mails destinés au professionnel : inchangés (pas le gabarit client)", () => {
    for (const m of [proNotificationEmail(A), proReminderEmail(A), proCancellationEmail(A), paymentReceivedProEmail(A, { amountCents: 6300, isDeposit: false })]) {
      expect(m.html).not.toContain(LAYOUT_MARK)
    }
  })

  it("abonnements : e-mails client au gabarit commun, e-mails pro inchangés", () => {
    const client = renderCustomerSubscriptionEmail("request_rejected", { businessName: "Atelier Alpha", customerName: "Jean", replyEmail: "contact@alpha.fr" })
    expect(client.html).toContain(LAYOUT_MARK)
    expect(client.html).toContain("Bonjour Jean,")
    expect(client.html).toContain("Répondez à cet e-mail")
    const pro = renderCustomerSubscriptionEmail("payment_failed_pro", { businessName: "Atelier Alpha", payload: { amountCents: 3900 } })
    expect(pro.html).not.toContain(LAYOUT_MARK)
    const link = renderPaymentLinkEmail({
      customerName: "Jean",
      businessName: "Atelier Alpha",
      planName: "Entretien",
      priceLabel: "39,00 €",
      intervalLabel: "par mois",
      url: "https://www.detailflow.fr/abonnement-entretien/TOKEN?tenant=atelier-alpha",
      replyEmail: "contact@alpha.fr",
    })
    expect(link.html).toContain(LAYOUT_MARK)
    expect(link.html).toContain("Finaliser mon abonnement")
    expect(link.html).toContain("/abonnement-entretien/TOKEN")
  })

  it("abonnement : une URL de bouton non https n'est jamais rendue", () => {
    const r = renderCustomerSubscriptionEmail("initial_cleaning_done", { businessName: "A", ctaUrl: "javascript:alert(1)" })
    expect(r.html).not.toContain("javascript:")
    expect(r.html).not.toContain("Activer ma formule")
  })
})

describe("L119 — montants repris des données (centimes, aucun calcul)", () => {
  it("confirmation : total, lignes, options, déplacement, acompte demandé", () => {
    const html = clientConfirmationEmail(A).html
    expect(html).toContain(formatPrice(6300))
    expect(html).toContain(formatPrice(5300))
    expect(html).toContain("Options")
    expect(html).toContain("Déplacement")
    expect(html).toContain(`Acompte demandé : ${formatPrice(2000)}`)
    expect(html).toContain("RES-A-001")
    expect(html).toContain("IBAN sur demande")
  })

  it("confirmation sans acompte : aucune pastille d'acompte", () => {
    expect(clientConfirmationEmail({ ...A, depositCents: 0 }).html).not.toContain("Acompte demandé")
  })

  it("paiement reçu : « ✓ Réglée » si intégral, « Acompte payé » si solde restant", () => {
    const full = paymentReceivedClientEmail(A, { amountCents: 6300, isDeposit: false }).html
    expect(full).toContain("✓ Réglée")
    expect(full).toContain("paiement intégral")
    const dep = paymentReceivedClientEmail(A, { amountCents: 2000, isDeposit: true, remainingCents: 4300 }).html
    expect(dep).toContain("Acompte payé")
    expect(dep).toContain("Solde")
    expect(dep).toContain(formatPrice(4300))
    expect(dep).not.toContain("✓ Réglée")
  })

  it("remboursement : montant remboursé et reste réglé", () => {
    const html = refundConfirmationClientEmail(A, { amountCents: 2000, fullyRefunded: false, remainingPaidCents: 4300 }).html
    expect(html).toContain(formatPrice(2000))
    expect(html).toContain(formatPrice(4300))
    expect(html).toContain("partiellement remboursé")
  })
})

describe("L119 — pastille facture (trois états) et avoir", () => {
  it("invoicePill : réglée / acompte payé / à régler", () => {
    expect(invoicePill(6300, 0)).toEqual({ text: "✓ Réglée", tone: "ok" })
    expect(invoicePill(6300, -1).text).toBe("✓ Réglée")
    expect(invoicePill(6300, 4300)).toEqual({ text: "Acompte payé", tone: "warn" })
    expect(invoicePill(6300, 6300, "lundi 7 décembre 2026").text).toBe("À régler avant le lundi 7 décembre 2026")
    expect(invoicePill(6300, 6300).text).toBe("À régler")
    expect(invoicePill(0, 0).text).toBe("✓ Réglée")
  })

  it("facture : pastille, total et reste à régler dans la devise de la facture", () => {
    const base = { customerName: "Christine", invoiceNumber: "FAC-2026-0008", totalCents: 6300, businessName: "Atelier Alpha", currencyCode: "CHF" }
    const paid = invoiceEmail({ ...base, balanceCents: 0 }).html
    expect(paid).toContain("✓ Réglée")
    expect(paid).toContain(formatMoney(6300, "CHF"))
    expect(paid).toContain("Reste à régler")
    expect(invoiceEmail({ ...base, balanceCents: 4300 }).html).toContain("Acompte payé")
    const due = invoiceEmail({ ...base, balanceCents: 6300, dueDate: "2026-12-07" }).html
    expect(due).toContain("À régler avant le")
    expect(due).toContain("Échéance")
  })

  it("avoir : « Total crédité », sans pastille ni « Reste à régler »", () => {
    const html = invoiceEmail({ customerName: "C", invoiceNumber: "AVO-1", totalCents: 6300, balanceCents: 6300, businessName: "A", isCreditNote: true, originalRef: { number: "FAC-9", issueDate: null } }).html
    expect(html).toContain("Total crédité")
    expect(html).toContain("FAC-9")
    expect(html).not.toContain("Reste à régler")
    expect(html).not.toMatch(/Réglée|Acompte payé|À régler/)
  })

  it("facture : texte personnalisé du detailer conservé (variables remplacées, échappé)", () => {
    const html = invoiceEmail({ customerName: "Christine", invoiceNumber: "FAC-7", totalCents: 100, balanceCents: 0, businessName: "Alpha", customBody: "Merci {{client}} pour <b>{{numero}}</b>" }).html
    expect(html).toContain("Merci Christine pour &lt;b&gt;FAC-7&lt;/b&gt;")
  })

  it("facture : bloc véhicule et bouton « Reprendre rendez-vous », aucun téléchargement", () => {
    const html = invoiceEmail({
      customerName: "C", invoiceNumber: "FAC-1", totalCents: 6300, balanceCents: 0, businessName: "Alpha",
      vehicleLabel: "Volkswagen Golf", serviceLine: "Lavage intérieur et extérieur · Compacte",
      newBookingUrl: "https://www.detailflow.fr/reservation?tenant=alpha", legalLine: "1 rue X · SIRET 123",
    }).html
    expect(html).toContain("Volkswagen Golf")
    expect(html).toContain("Reprendre rendez-vous")
    expect(html).toContain("SIRET 123")
    expect(html).not.toMatch(/Télécharger/i)
  })
})

describe("L119 — véhicule, contact, logo, échappement", () => {
  it("phrases véhicule : modèle s'il existe, sinon « véhicule »", () => {
    expect(statusCompletedEmail(A).html).toContain("Votre Golf est nickel")
    expect(statusCompletedEmail(noVehicle).html).toContain("Votre véhicule est nickel")
    expect(clientConfirmationEmail(A).html).toContain("Volkswagen Golf")
    expect(clientConfirmationEmail(noVehicle).html).toContain("SUV")
    expect(vehicleModelLabel(" Peugeot ", "308")).toBe("Peugeot 308")
    expect(vehicleModelLabel(null, "")).toBeNull()
    expect(vehicleShortName("Peugeot", null)).toBe("Peugeot")
    expect(vehicleShortName(null, null)).toBe("véhicule")
  })

  it("« Répondez à cet e-mail » seulement si une adresse de réponse existe ; téléphone seulement s'il existe", () => {
    const withAll = reminderEmail(A).html
    expect(withAll).toContain("Répondez à cet e-mail")
    expect(withAll).toContain("06 11 11 11 11")
    const none = reminderEmail({ ...A, businessEmail: null, businessPhone: null }).html
    expect(none).not.toContain("Répondez à cet e-mail")
    expect(none).not.toContain("tel:")
  })

  it("boutons : « Voir mon rendez-vous » seulement avec lien de gestion ; « Reprendre rendez-vous »", () => {
    const html = clientConfirmationEmail(A).html
    expect(html).toContain("Voir mon rendez-vous")
    expect(html).toContain("Reprendre rendez-vous")
    expect(clientConfirmationEmail({ ...A, manageUrl: null }).html).not.toContain("Voir mon rendez-vous")
  })

  it("logo du detailer si fourni, sinon initiale", () => {
    expect(reminderEmail(A).html).toContain('src="https://www.detailflow.fr/api/company-logo?company=atelier-alpha"')
    const noLogo = reminderEmail({ ...A, logoUrl: null }).html
    expect(noLogo).not.toContain("<img")
    expect(noLogo).toMatch(/>A<\/div>/)
  })

  it("companyLogoEmailUrl : URL absolue seulement si logo + domaine racine", () => {
    expect(companyLogoEmailUrl("atelier alpha", true, "detailflow.fr")).toBe("https://www.detailflow.fr/api/company-logo?company=atelier%20alpha")
    expect(companyLogoEmailUrl("a", false, "detailflow.fr")).toBeNull()
    expect(companyLogoEmailUrl("a", true, "")).toBeNull()
    expect(companyLogoEmailUrl(null, true, "detailflow.fr")).toBeNull()
  })

  it("échappement HTML de toutes les valeurs client / tenant", () => {
    const evil = "<img src=x onerror=alert(1)>"
    const b: BookingEmailData = { ...A, customerName: evil, businessName: evil, address: evil, items: [{ ...A.items[0], vehicleModel: evil }] }
    for (const [name, m] of Object.entries(clientMails(b))) {
      expect(m.html, name).not.toContain("<img src=x")
      expect(m.html, name).toContain("&lt;img src=x")
    }
    const layout = clientEmailLayout({ identity: { businessName: "A", logoUrl: "javascript:alert(1)" }, title: "T", primary: { label: "Go", url: "javascript:alert(1)" } })
    expect(layout).not.toContain("javascript:")
  })

  it("isolation tenant : rien du tenant B dans l'e-mail du tenant A", () => {
    const all = [
      ...Object.values(clientMails(A)),
      invoiceEmail({ customerName: "C", invoiceNumber: "F", totalCents: 1, balanceCents: 0, businessName: "Atelier Alpha", businessEmail: "contact@alpha.fr", businessPhone: "06 11 11 11 11", logoUrl: A.logoUrl }),
    ]
    for (const m of all) for (const marker of B_MARKERS) expect(m.html).not.toContain(marker)
  })
})

describe("L119 — câblage serveur (identité du tenant de l'e-mail uniquement)", () => {
  it("réservations : logo lu sur l'entreprise de la réservation, véhicule depuis les lignes", () => {
    const src = read("lib/email/notifications.ts")
    expect(src).toMatch(/logoUrl: companies\.logoUrl/)
    expect(src).toContain("eq(companies.id, booking.companyId)")
    expect(src).toContain("companyLogoEmailUrl(")
    expect(src).toContain("vehicleModel: it.vehicleModel")
  })

  it("facture : logo et lien du tenant de requireCompanyMember, jamais d'un paramètre", () => {
    const src = read("lib/invoice/actions.ts")
    const fn = src.slice(src.indexOf("export async function sendInvoiceEmail"))
    expect(fn).toContain("companyLogoEmailUrl(tenant.slug, Boolean(tenant.logoUrl))")
    expect(fn).toContain('tenantPublicPathUrl("/reservation", tenant.slug')
    expect(fn).not.toMatch(/formData|searchParams/)
  })

  it("demandes spéciales : logo lu pour la même entreprise", () => {
    const src = read("lib/email/custom-requests.ts")
    expect(src).toContain("logoUrl: companies.logoUrl")
    expect(src).toContain("eq(companies.id, companyId)")
  })

  it("abonnements : adresse de réponse transmise au rendu", () => {
    expect(read("lib/customer-subscriptions/notifications.ts")).toContain("replyEmail: replyTo")
    expect(read("lib/customer-subscriptions/payment-link.ts")).toContain("replyEmail: replyTo")
  })
})

describe("L119 — version texte", () => {
  it("htmlToPlainText : texte lisible, liens conservés, entités décodées", () => {
    const txt = htmlToPlainText(clientConfirmationEmail(A).html)
    expect(txt).toContain("Bonjour Christine,")
    expect(txt).toContain("Voir mon rendez-vous (https://www.detailflow.fr/reservation/gerer/tokA?tenant=atelier-alpha)")
    expect(txt).toContain("Envoyé avec DetailFlow")
    expect(txt).not.toMatch(/<[a-z]/i)
    expect(txt).not.toContain("&amp;")
    expect(txt).not.toContain("prefers-color-scheme")
  })

  it("htmlToPlainText : cas simples", () => {
    expect(htmlToPlainText('<p>A &amp; B</p><p><a href="https://x.fr/?a=1&amp;b=2">Lien</a></p>')).toBe("A & B\nLien (https://x.fr/?a=1&b=2)")
    expect(htmlToPlainText('<a href="https://x.fr">https://x.fr</a>')).toBe("https://x.fr")
  })
})

describe("L119 — sendEmail envoie aussi la version texte", () => {
  const sent: Record<string, unknown>[] = []
  beforeEach(() => {
    sent.length = 0
    vi.resetModules()
    vi.stubEnv("RESEND_API_KEY", "re_test_dummy")
    vi.doMock("resend", () => ({
      Resend: class {
        emails = {
          send: async (payload: Record<string, unknown>) => {
            sent.push(payload)
            return { data: { id: "id_1" }, error: null }
          },
        }
      },
    }))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.doUnmock("resend")
  })

  it("text dérivé du HTML, replyTo conservé", async () => {
    const { sendEmail } = await import("@/lib/email/send")
    const res = await sendEmail({ to: "c@x.fr", subject: "S", html: '<p>Bonjour</p><a href="https://x.fr">Voir</a>', replyTo: "pro@x.fr" })
    expect(res.ok).toBe(true)
    expect(sent[0].text).toBe("Bonjour\nVoir (https://x.fr)")
    expect(sent[0].replyTo).toBe("pro@x.fr")
  })
})
