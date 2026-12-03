/**
 * L107 — Implémentation SUPER PDP. URL et clé lues en variables d'env (jamais en dur) ;
 * on n'appelle QUE l'URL configurée (environnement de test du prestataire).
 * shortcut: chemins d'API supposés, à vérifier dans la documentation SUPER PDP avant tout envoi réel.
 */
import { NOT_CONFIGURED, type EInvoicingProvider, type EInvoicingResult } from "./provider"

export type SuperPdpConfig = { url?: string; key?: string; fetchImpl?: typeof fetch }

export function createSuperPdpProvider(cfg: SuperPdpConfig = {}): EInvoicingProvider {
  const base = () => (cfg.url ?? process.env.SUPERPDP_API_URL ?? "").trim().replace(/\/+$/, "")
  const key = () => (cfg.key ?? process.env.SUPERPDP_API_KEY ?? "").trim()

  async function call<T>(path: string, init: { method: string; body?: BodyInit; headers?: Record<string, string> }): Promise<EInvoicingResult<T>> {
    if (!base() || !key()) return { ok: false, error: NOT_CONFIGURED }
    try {
      const res = await (cfg.fetchImpl ?? fetch)(`${base()}${path}`, {
        method: init.method,
        body: init.body,
        headers: { Authorization: `Bearer ${key()}`, ...init.headers },
      })
      if (!res.ok) return { ok: false, error: `La plateforme a refusé la demande (${res.status}).` }
      return { ok: true, ...((await res.json()) as T) } as EInvoicingResult<T>
    } catch {
      return { ok: false, error: "La plateforme de facturation électronique est injoignable." }
    }
  }
  const json = { "Content-Type": "application/json" }

  return {
    id: "superpdp",
    registerCompany: (c) =>
      call("/companies", {
        method: "POST",
        headers: { ...json, "Idempotency-Key": `company-${c.companyId}` },
        body: JSON.stringify({ name: c.legalName, registrationNumber: c.registrationNumber }),
      }),
    sendInvoice: (i) =>
      call("/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/pdf", "Idempotency-Key": `invoice-${i.companyId}-${i.invoiceId}` },
        body: new Uint8Array(i.facturX),
      }),
    receiveInvoices: (companyId) => call(`/invoices/received?company=${companyId}`, { method: "GET" }),
    getStatus: (id) => call(`/invoices/${encodeURIComponent(id)}/status`, { method: "GET" }),
  }
}
