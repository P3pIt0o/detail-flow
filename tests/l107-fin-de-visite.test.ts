import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({
  saveVisitNoteAction: vi.fn(),
  recordVisitPhotoAction: vi.fn(),
  deleteVisitPhotoAction: vi.fn(),
  finishVisitAction: vi.fn(),
}))

import { FinishRefusal } from "@/components/admin/visit/visit-flow"
import { draftBlockedMessage, issuanceBlockedMessage } from "@/lib/invoice/legal-mentions"

const render = (error: string, tenant: string | null = null) =>
  renderToStaticMarkup(createElement(FinishRefusal, { error, invoiceId: 42, tenant }))
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")

const NOT_RECORDED = "Le paiement n'est pas encore enregistré."
const SETTINGS = "Ouvrir les réglages de facturation"

describe("L107 — fin de visite : émission refusée", () => {
  it("mention du brouillon manquante : lien vers le brouillon, pas de lien réglages", () => {
    const html = render(draftBlockedMessage(["l'adresse du client"]))
    expect(html).toContain(NOT_RECORDED)
    expect(html).toContain('href="/admin/factures/42"')
    expect(html).toContain("Compléter la facture")
    expect(html).not.toContain(SETTINGS)
  })

  it("profil vendeur incomplet : lien réglages en plus du brouillon", () => {
    const html = render(issuanceBlockedMessage(["Identité légale"]))
    expect(html).toContain(NOT_RECORDED)
    expect(html).toContain("Compléter la facture")
    expect(html).toContain(SETTINGS)
    expect(html).toContain('href="/admin/parametres?tab=invoicing"')
  })

  it("boutons empilés sur téléphone, côte à côte sur grand écran, phrase au-dessus", () => {
    const html = render(issuanceBlockedMessage(["Identité légale"]))
    const row = html.indexOf('class="flex flex-col gap-2 sm:flex-row"')
    expect(row).toBeGreaterThan(html.indexOf(NOT_RECORDED))
    expect(html.indexOf("Compléter la facture")).toBeGreaterThan(row)
    expect(html.indexOf(SETTINGS)).toBeGreaterThan(row)
  })

  it("le paramètre tenant est conservé sur les deux liens", () => {
    const html = render(issuanceBlockedMessage(["Identité légale"]), "atelier-a")
    expect(html).toContain('href="/admin/factures/42?tenant=atelier-a"')
    expect(html).toContain('href="/admin/parametres?tab=invoicing&tenant=atelier-a"')
  })

  it.each(["Le paiement n'a pas pu être enregistré.", "Facture annulée.", "Ajoutez au moins une ligne avant d'émettre la facture."])(
    "autre erreur (%s) : « Voir la facture » seulement",
    (error) => {
      const html = render(error)
      expect(html).toContain("Voir la facture")
      expect(html).toContain('href="/admin/factures/42"')
      expect(html).not.toContain(NOT_RECORDED)
      expect(html).not.toContain("Compléter la facture")
      expect(html).not.toContain(SETTINGS)
    },
  )
})
