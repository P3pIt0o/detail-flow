import "server-only"
/**
 * L178 — Champs d'un kit « à mon nom » : lecture seule. `user` vient de la session serveur ; les données
 * d'entreprise ne sont lues que pour un OWNER ou ADMIN membre (relu en base), filtrées par son `companyId`.
 */
import { and, asc, eq } from "drizzle-orm"
import { getCompanyMemberContext } from "@/lib/admin"
import { db } from "@/lib/db"
import { services, settings, tenantSeoSettings } from "@/lib/db/schema"
import { formatMoney } from "@/lib/format"
import { isMemberOfCompany } from "@/lib/formation/flow-import"
import type { FormationUser } from "@/lib/formation/session"
import { getAnswers } from "@/lib/formation/store"
import { printedLegalForm } from "@/lib/invoice/legal-mentions"
import { getLogoDataUrl } from "@/lib/invoice/logo"
import type { KitProfile } from "./content"

export async function loadKitProfile(user: FormationUser): Promise<KitProfile> {
  const answers = await getAnswers(user.id)
  const name = user.name.trim()
  const profile: KitProfile = {
    fields: { prenom: name.split(/\s+/)[0], nom: name, email: user.email },
    formules: (answers.formules ?? []).map((f) => ({ nom: f.nom, contenu: f.contenu, prix: formatMoney(f.prixCents) })),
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
  const company: Record<string, string | null | undefined> = {
    entreprise: config?.businessName || tenant.name,
    siren: config?.legalRegistrationNumber || config?.invoiceSiret,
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

  if (profile.formules.length === 0) {
    const rows = await db
      .select({ name: services.name, description: services.description, price: services.basePriceCents })
      .from(services)
      .where(and(eq(services.companyId, tenant.id), eq(services.visible, true)))
      .orderBy(asc(services.sortOrder))
    profile.formules = rows.map((r) => ({
      nom: r.name,
      contenu: r.description ?? "",
      prix: r.price > 0 ? formatMoney(r.price, tenant.currency) : "[TON PRIX]",
    }))
  }

  const logo = await getLogoDataUrl(config?.invoiceLogoPathname || tenant.logoUrl)
  if (logo && /^data:image\/(png|jpe?g);/.test(logo)) profile.logo = logo
  return profile
}
