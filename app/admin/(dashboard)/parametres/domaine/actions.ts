"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { getBookingDistributionMode } from "@/lib/company/booking-distribution"
import { customDomainsEnabled } from "@/lib/custom-domains/shared"
import { removeDomain, saveDomain, verifyNow } from "@/lib/custom-domains/service"

/**
 * L92 — actions de l'écran « Mon domaine ». `companyId` vient UNIQUEMENT de
 * requireCompanyMember (propriétaire ou administrateur ; employé refusé). Le droit
 * `custom_domain` est revérifié côté serveur dans le service.
 */
const DOMAIN_MANAGER_ROLES: Role[] = ["OWNER", "ADMIN"]
const PATH = "/admin/parametres/domaine"

type Result = { ok: true; message?: string } | { ok: false; error: string }

async function guard(): Promise<{ companyId: number } | { error: string }> {
  if (!customDomainsEnabled()) return { error: "Cette fonctionnalité n'est pas encore disponible." }
  const { tenant } = await requireCompanyMember(DOMAIN_MANAGER_ROLES)
  // Sites sur mesure et mode « widget seul » : écran masqué, actions refusées.
  if (tenant.customSiteKey?.trim()) return { error: "Indisponible pour ce site." }
  if ((await getBookingDistributionMode(tenant.id)) === "widget") return { error: "Indisponible pour ce site." }
  return { companyId: tenant.id }
}

export async function saveCustomDomainAction(domain: string): Promise<Result> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  const res = await saveDomain(g.companyId, domain)
  if (res.ok) revalidatePath(PATH)
  return res
}

const VERIFY_MESSAGES: Record<string, string> = {
  active: "Votre domaine est actif.",
  txt_missing: "La preuve de propriété (ligne TXT) n'est pas encore visible.",
  dns_not_ready: "L'adresse ne pointe pas encore vers votre page : vérifiez la ligne CNAME.",
  taken: "Cette adresse est déjà utilisée par une autre page.",
  vercel_error: "La vérification est momentanément indisponible. Réessayez plus tard.",
}

export async function verifyCustomDomainAction(): Promise<Result> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  const res = await verifyNow(g.companyId)
  revalidatePath(PATH)
  if (!res.ok) return res
  return { ok: true, message: VERIFY_MESSAGES[res.result] }
}

export async function removeCustomDomainAction(): Promise<Result> {
  const g = await guard()
  if ("error" in g) return { ok: false, error: g.error }
  const res = await removeDomain(g.companyId)
  if (res.ok) revalidatePath(PATH)
  return res
}
