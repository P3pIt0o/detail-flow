/** L107 — Plateforme de secours (Iopole) : « non disponible », même interface que SUPER PDP. */
import { NOT_AVAILABLE, type EInvoicingProvider } from "./provider"

const unavailable = async () => ({ ok: false as const, error: NOT_AVAILABLE })

export function createIopoleProvider(): EInvoicingProvider {
  return { id: "iopole", registerCompany: unavailable, sendInvoice: unavailable, receiveInvoices: unavailable, getStatus: unavailable }
}
