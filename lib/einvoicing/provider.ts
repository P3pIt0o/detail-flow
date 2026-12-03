/**
 * L107 — Interface de facturation électronique, indépendante de la plateforme agréée.
 * Aucun contrôle de droit ici : il est fait côté serveur dans `index.ts` (canUseFeature "e_invoicing").
 */
export type EInvoicingResult<T = Record<string, never>> =
  | ({ ok: true } & T)
  | { ok: false; error: string }

export type EInvoicingCompany = {
  companyId: number
  legalName: string
  /** SIREN (9 chiffres) ou SIRET (14). */
  registrationNumber: string
}

export type EInvoicingProvider = {
  id: "superpdp" | "iopole"
  /** Inscrit l'entreprise dans l'annuaire de la plateforme. */
  registerCompany(company: EInvoicingCompany): Promise<EInvoicingResult<{ externalId: string }>>
  /** Envoie une facture Factur-X (PDF/A-3 + XML EN16931). `invoiceId` sert de clé d'idempotence. */
  sendInvoice(input: {
    companyId: number
    invoiceId: number
    number: string
    facturX: Buffer
  }): Promise<EInvoicingResult<{ externalId: string }>>
  /** Factures reçues pour l'entreprise (ids de la plateforme). */
  receiveInvoices(companyId: number): Promise<EInvoicingResult<{ invoices: { externalId: string; number: string | null }[] }>>
  /** Statut d'une facture envoyée. */
  getStatus(externalId: string): Promise<EInvoicingResult<{ status: string }>>
}

export const NOT_CONFIGURED = "Facturation électronique non configurée : renseignez l'URL et la clé de la plateforme."
export const NOT_IMPLEMENTED = "Plateforme de secours non branchée pour l'instant."
