/**
 * L107 — Point d'entrée serveur de la facturation électronique.
 * Règles : `EINVOICING_PROVIDER` (superpdp par défaut | iopole | none) ; entreprises suisses non concernées ;
 * fonctionnalité réservée aux abonnés, contrôlée côté serveur (`canUseFeature`). `companyId` vient de l'appelant
 * serveur (requireCompanyMember), jamais du navigateur.
 */
import { canUseFeature } from "@/lib/licensing/enforce"
import { createIopoleProvider } from "./iopole"
import { createSuperPdpProvider } from "./superpdp"
import type { EInvoicingProvider, EInvoicingResult } from "./provider"

export const EINVOICING_UPGRADE_MESSAGE =
  "L'envoi et la réception par une plateforme agréée font partie de l'offre payante. Passez à l'offre payante pour les activer."
export const EINVOICING_OFF_MESSAGE = "La facturation électronique est désactivée."
export const EINVOICING_NOT_CONCERNED_MESSAGE = "Les entreprises suisses ne sont pas concernées par la facturation électronique française."

export function configuredProvider(env: string | undefined = process.env.EINVOICING_PROVIDER): EInvoicingProvider | null {
  const v = (env ?? "").trim().toLowerCase() || "superpdp"
  if (v === "none") return null
  return v === "iopole" ? createIopoleProvider() : createSuperPdpProvider()
}

/** Fournisseur autorisé pour cette entreprise, ou la raison du refus. */
export async function resolveEInvoicing(
  companyId: number,
  country: string | null | undefined,
): Promise<{ ok: true; provider: EInvoicingProvider } | { ok: false; error: string }> {
  if ((country ?? "FR").toUpperCase() === "CH") return { ok: false, error: EINVOICING_NOT_CONCERNED_MESSAGE }
  const provider = configuredProvider()
  if (!provider) return { ok: false, error: EINVOICING_OFF_MESSAGE }
  if (!(await canUseFeature(companyId, "e_invoicing"))) return { ok: false, error: EINVOICING_UPGRADE_MESSAGE }
  return { ok: true, provider }
}

type P = EInvoicingProvider
async function guarded<T>(
  companyId: number,
  country: string | null | undefined,
  run: (p: P) => Promise<EInvoicingResult<T>>,
): Promise<EInvoicingResult<T>> {
  const r = await resolveEInvoicing(companyId, country)
  return r.ok ? run(r.provider) : r
}

export const registerCompanyOnPlatform = (
  country: string | null | undefined,
  c: Parameters<P["registerCompany"]>[0],
) => guarded(c.companyId, country, (p) => p.registerCompany(c))

export const sendInvoiceToPlatform = (
  country: string | null | undefined,
  i: Parameters<P["sendInvoice"]>[0],
) => guarded(i.companyId, country, (p) => p.sendInvoice(i))

export const receiveInvoicesFromPlatform = (companyId: number, country: string | null | undefined) =>
  guarded(companyId, country, (p) => p.receiveInvoices(companyId))

export const getPlatformInvoiceStatus = (companyId: number, country: string | null | undefined, externalId: string) =>
  guarded(companyId, country, (p) => p.getStatus(externalId))
