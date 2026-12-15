import "server-only"
/**
 * L178 — Champs d'un kit « à mon nom » : lecture seule. `user` vient de la session serveur ; les données
 * d'entreprise ne sont lues que pour un OWNER ou ADMIN membre (relu en base), filtrées par son `companyId`.
 */
import { and, asc, eq } from "drizzle-orm"
import { getCompanyMemberContext } from "@/lib/admin"
import { getServicePrices, getVehicleTypes } from "@/lib/booking/queries"
import { db } from "@/lib/db"
import { services, settings, tenantSeoSettings } from "@/lib/db/schema"
import { formatMoney } from "@/lib/format"
import { isMemberOfCompany } from "@/lib/formation/flow-import"
import type { FormationUser } from "@/lib/formation/session"
import { getAnswers } from "@/lib/formation/store"
import { printedLegalForm } from "@/lib/invoice/legal-mentions"
import { getLogoDataUrl } from "@/lib/invoice/logo"
import type { KitProfile } from "./content"

/** Prestations visibles de l'entreprise, au prix le plus bas réellement réservable (tarif véhicule, sinon base). */
async function companyFormulas(companyId: number, currency: string): Promise<KitProfile["formules"]> {
  const rows = await db
    .select({ id: services.id, name: services.name, description: services.description, basePriceCents: services.basePriceCents })
    .from(services)
    .where(and(eq(services.companyId, companyId), eq(services.visible, true)))
    .orderBy(asc(services.sortOrder))
  if (rows.length === 0) return []
  const [vehicles, prices] = await Promise.all([getVehicleTypes(companyId), getServicePrices(companyId)])
  return rows.map((r) => {
    const all = vehicles.length
      ? vehicles.map((v) => prices.find((p) => p.serviceId === r.id && p.vehicleTypeId === v.id)?.priceCents ?? r.basePriceCents)
      : [r.basePriceCents]
    const set = all.filter((c) => c > 0)
    const from = new Set(set).size > 1 ? "à partir de " : ""
    return {
      nom: r.name,
      contenu: r.description ?? "",
      prix: set.length ? from + formatMoney(Math.min(...set), currency) : "[TON PRIX]",
    }
  })
}

export async function loadKitProfile(user: FormationUser): Promise<KitProfile> {
  const answers = await getAnswers(user.id)
  const fromAnswers = (currency?: string) =>
    (answers.formules ?? []).map((f) => ({ nom: f.nom, contenu: f.contenu, prix: formatMoney(f.prixCents, currency) }))
  const name = user.name.trim()
  const profile: KitProfile = {
    // L'inscription à la formation ne demande que le prénom : un mot seul laisse le nom à écrire à la suite.
    fields: { prenom: name.split(/\s+/)[0], email: user.email, ...(name ? { nom: /\s/.test(name) ? name : `${name} ______________` } : {}) },
    formules: fromAnswers(),
    logo: null,
  }

  const ctx = await getCompanyMemberContext()
  if (!ctx || ctx.user.id !== user.id || (ctx.role !== "OWNER" && ctx.role !== "ADMIN")) return profile
  const { tenant } = ctx
  if (!(await isMemberOfCompany(user.id, tenant.id))) return profile

  const [config] = await db.select().from(settings).where(eq(settings.companyId, tenant.id)).limit(1)
  // Table récente : une migration en retard ne doit pas bloquer le document.
  const [seo] = await db
    .select({ url: tenantSeoSettings.googleBusinessUrl })
    .from(tenantSeoSettings)
    .where(eq(tenantSeoSettings.companyId, tenant.id))
    .limit(1)
    .catch(() => [])

  const address = config?.invoiceCompanyAddress || [tenant.address, [tenant.postalCode, tenant.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  const registration = config?.legalRegistrationNumber || config?.invoiceSiret
  const digits = registration?.replace(/\s/g, "") ?? ""
  const company: Record<string, string | null | undefined> = {
    entreprise: config?.businessName || tenant.name,
    // Un SIRET (14 chiffres) est ramené au SIREN.
    siren: /^\d{14}$/.test(digits) ? digits.slice(0, 9) : registration,
    adresse: address,
    ville: tenant.city,
    telephone: config?.businessPhone || tenant.phone,
    email: config?.businessEmail || tenant.email,
    forme: printedLegalForm(config?.legalForm, tenant.country),
    tva:
      config?.vatEnabled && config.vatNumber
        ? `n° ${config.vatNumber}`
        : config?.vatStatus === "exempt"
          ? config.vatExemptNote
          : null,
    avis: seo?.url,
  }
  for (const [key, value] of Object.entries(company)) if (value?.trim()) profile.fields[key] = value.trim()
  // Un ADMIN salarié n'est pas le vendeur.
  if (ctx.role === "OWNER") profile.fields.proprietaire = profile.fields.nom

  const listed = await companyFormulas(tenant.id, tenant.currency)
  profile.formules = listed.length ? listed : fromAnswers(tenant.currency)

  const logo = await getLogoDataUrl(config?.invoiceLogoPathname || tenant.logoUrl)
  if (logo && /^data:image\/(png|jpe?g);/.test(logo)) profile.logo = logo
  return profile
}
