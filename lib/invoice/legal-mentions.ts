/**
 * L107 — Mentions légales des factures : logique PURE et testable.
 *
 * - Liste des éléments INDISPENSABLES manquants (réutilise `computeBillingSetup`,
 *   source unique de vérité de la checklist « Facturation ») → blocage de l'émission.
 * - Forme juridique imprimée (« Entrepreneur individuel (EI) » pour une EI / micro).
 * - Mentions ajoutées au PDF (forme, catégorie de l'opération, pénalités de retard),
 *   imprimées UNIQUEMENT sur les factures émises après L107 (`issuerLegalForm`
 *   non nul) : le rendu d'une facture déjà émise ne change jamais.
 */
import { computeBillingSetup, type BillingSetupInput } from "@/lib/billing/setup-checklist"
import { LEGAL_FORM_OTHER, LEGAL_FORM_UNKNOWN } from "@/lib/billing/legal-forms"

export const BILLING_SETTINGS_PATH = "Réglages › Paiements et factures › Facturation"

/** Catégorie de l'opération : DetailFlow ne facture que des prestations (detailing). */
export const OPERATION_CATEGORY_LABEL = "Catégorie : prestation de services"

/** Art. L441-10 et D441-5 du Code de commerce (client professionnel). Aucun taux inventé. */
export const LATE_PAYMENT_PENALTIES_MENTION =
  "En cas de retard de paiement : pénalités au taux d'intérêt appliqué par la BCE à son opération de refinancement la plus récente majoré de 10 points, et indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce)."

type SettingsLike = {
  billingProfileConfirmedAt?: Date | string | null
  legalForm?: string | null
  legalRegistrationNumber?: string | null
  invoiceSiret?: string | null
  vatNumber?: string | null
  vatStatus?: string | null
  vatEnabled?: boolean | null
  vatExemptNote?: string | null
  defaultCurrency?: string | null
  invoiceCompanyAddress?: string | null
  invoiceIban?: string | null
  invoiceDueDays?: number | null
  invoicePrefix?: string | null
  frBusinessCategory?: string | null
}

/** Même correspondance que la page Réglages (`app/admin/(dashboard)/parametres/page.tsx`). */
export function billingSetupInputFromSettings(
  s: SettingsLike | null | undefined,
  companyCountry: string | null | undefined,
): BillingSetupInput {
  const country = (companyCountry ?? "FR").toUpperCase()
  return {
    country,
    confirmed: Boolean(s?.billingProfileConfirmedAt),
    // Options spéciales du choix (« je ne sais pas », « autre » non précisé) = forme non renseignée.
    legalForm: s?.legalForm === LEGAL_FORM_UNKNOWN || s?.legalForm === LEGAL_FORM_OTHER ? null : s?.legalForm,
    legalRegistrationNumber: s?.legalRegistrationNumber ?? (country === "FR" ? s?.invoiceSiret : ""),
    vatNumber: s?.vatNumber,
    vatStatus: s?.vatStatus,
    vatEnabled: s?.vatEnabled ?? false,
    vatExemptNote: s?.vatExemptNote,
    defaultCurrency: s?.defaultCurrency,
    invoiceCompanyAddress: s?.invoiceCompanyAddress,
    invoiceIban: s?.invoiceIban,
    invoiceDueDays: s?.invoiceDueDays,
    invoicePrefix: s?.invoicePrefix,
    frBusinessCategory: s?.frBusinessCategory,
  }
}

/** Libellés des éléments indispensables non terminés (vide = émission possible). */
export function missingMandatoryBillingItems(input: BillingSetupInput): string[] {
  return computeBillingSetup(input)
    .items.filter((i) => i.mandatory && i.state !== "done")
    .map((i) => i.label)
}

export function issuanceBlockedMessage(missing: string[], document: "facture" | "avoir" = "facture"): string {
  const what = document === "avoir" ? "l'avoir" : "la facture"
  // « paramètres de facturation » : reconnu par la fin de visite (visit-actions.ts) pour afficher le bouton.
  return `Impossible d'émettre ${what} : renseignez ${missing.join(", ")} dans vos paramètres de facturation (${BILLING_SETTINGS_PATH}).`
}

/** Mentions propres à la FACTURE (pas à l'avoir, dont l'en-tête client est figé). */
export function missingInvoiceDraftItems(draft: {
  customerName: string | null
  customerAddress: string | null
  serviceDate: string | null
  vatApplied: boolean
  /** Mention saisie par le pro, jamais inventée. */
  vatMention: string | null | undefined
}): string[] {
  const missing: string[] = []
  if (!draft.customerName?.trim()) missing.push("le nom du client")
  if (!draft.customerAddress?.trim()) missing.push("l'adresse du client")
  if (!draft.serviceDate) missing.push("la date de la prestation")
  if (!draft.vatApplied && !draft.vatMention?.trim()) missing.push("la mention expliquant l'absence de TVA")
  return missing
}

export function draftBlockedMessage(missing: string[]): string {
  return `Impossible d'émettre la facture : complétez ${missing.join(", ")} sur la facture en brouillon (menu Factures), puis enregistrez.`
}

const EI_FORMS =new Set(["micro-entreprise", "entreprise individuelle (ei)"])

/**
 * Forme juridique telle qu'imprimée. France, micro-entreprise ou EI →
 * « Entrepreneur individuel (EI) » (mention exigée pour l'entrepreneur
 * individuel). Autres formes : texte saisi. Vide / « je ne sais pas » → null.
 */
export function printedLegalForm(
  legalForm: string | null | undefined,
  country: string | null | undefined,
): string | null {
  const v = (legalForm ?? "").trim()
  if (!v || v.toLowerCase() === "unknown" || v === LEGAL_FORM_UNKNOWN || v === LEGAL_FORM_OTHER) return null
  if ((country ?? "FR").toUpperCase() === "FR" && EI_FORMS.has(v.toLowerCase())) return "Entrepreneur individuel (EI)"
  return v
}

export type InvoiceLegalExtras = {
  legalForm: string | null
  category: string | null
  latePenalties: string | null
}

/** Mentions ajoutées par L107, à partir du SEUL snapshot de la facture. */
export function invoiceLegalExtras(invoice: {
  issuerLegalForm: string | null
  issuerCountry: string | null
  customerType: string | null
  documentType: string | null
}): InvoiceLegalExtras {
  const legalForm = invoice.issuerLegalForm?.trim() || null
  // Facture émise avant L107 : rendu inchangé.
  if (!legalForm) return { legalForm: null, category: null, latePenalties: null }
  const frIssuer = (invoice.issuerCountry ?? "FR").toUpperCase() === "FR"
  const business = (invoice.customerType ?? "").trim() === "business"
  const credit = invoice.documentType === "credit_note"
  return {
    legalForm,
    category: OPERATION_CATEGORY_LABEL,
    // Un avoir ne demande aucun paiement : pas de pénalités de retard.
    latePenalties: frIssuer && business && !credit ? LATE_PAYMENT_PENALTIES_MENTION : null,
  }
}
