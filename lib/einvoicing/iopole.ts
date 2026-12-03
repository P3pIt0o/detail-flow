/** L107 — Plateforme de secours (Iopole) : squelette vide, même interface que SUPER PDP. */
import { NOT_IMPLEMENTED, type EInvoicingProvider } from "./provider"

const notYet = async () => ({ ok: false as const, error: NOT_IMPLEMENTED })

export function createIopoleProvider(): EInvoicingProvider {
  return { id: "iopole", registerCompany: notYet, sendInvoice: notYet, receiveInvoices: notYet, getStatus: notYet }
}
