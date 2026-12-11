import { describe, expect, it, vi } from "vitest"
import { getTableColumns } from "drizzle-orm"
import { getTableConfig } from "drizzle-orm/pg-core"

vi.mock("@/lib/db", () => ({ db: {} }))

import { clients, invoices } from "@/lib/db/schema"
import { packExportZip, type CompanyExport } from "@/lib/export/build"

describe("L107 — conservation et export des factures", () => {
  it("une facture ne dépend pas de la fiche client : la supprimer ne l'efface pas", () => {
    const referenced = getTableConfig(invoices).foreignKeys.map((fk) => fk.reference().foreignTable)
    expect(referenced).not.toContain(clients)
    const columns = Object.keys(getTableColumns(invoices))
    expect(columns).not.toContain("clientId")
    // Copies figées sur la facture.
    expect(columns).toEqual(expect.arrayContaining(["customerName", "customerAddress"]))
  })

  it("l'export CSV des ventes reprend la forme juridique figée", () => {
    const empty = Object.fromEntries(
      ["vehicleTypes", "serviceCategories", "services", "servicePrices", "options", "businessHours", "timeOff", "bookings", "bookingItems", "invoiceItems", "invoicePayments", "leads", "leadActivities"].map((k) => [k, []]),
    )
    const zip = packExportZip({ ...empty, invoices: [{ id: 1, issuerLegalForm: "SASU" }] } as unknown as CompanyExport)
    // Archive sans compression : le contenu est lisible tel quel.
    expect(Buffer.from(zip).toString("utf8")).toContain("id,issuerLegalForm\r\n1,SASU")
  })
})
