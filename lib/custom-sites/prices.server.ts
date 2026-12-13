import "server-only"
import { cache } from "react"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { customSitePrices } from "@/lib/db/schema"
import { getCurrentTenant } from "@/lib/tenant"
import { defaultPrices, mergePrices, type PriceLine, type SitePrices } from "./prices"
import { CLZ_PRICE_LINES } from "@/components/custom-sites/cleanyzer/prices"
import { SPIRIT_PRICE_LINES } from "@/components/custom-sites/spirit-acs/prices"
import { ROZAN_PRICE_LINES } from "@/components/custom-sites/rozan/prices"

const CATALOGS: Record<string, PriceLine[]> = {
  cleanyzer: CLZ_PRICE_LINES,
  "spirit-acs": SPIRIT_PRICE_LINES,
  rozan: ROZAN_PRICE_LINES,
}

/** Lignes de prix d'un site sur mesure, ou `null` si l'entreprise n'en a pas. */
export function priceLinesFor(siteKey: string | null | undefined): PriceLine[] | null {
  const key = (siteKey ?? "").trim()
  return Object.hasOwn(CATALOGS, key) ? CATALOGS[key] : null
}

// Table absente (migration non appliquée) ou lecture en échec : valeurs du code.
const readRows = cache(async (companyId: number) => {
  try {
    return await db.select().from(customSitePrices).where(eq(customSitePrices.companyId, companyId))
  } catch (error) {
    console.error("[L184] lecture des prix du site impossible, valeurs du code affichées", error)
    return []
  }
})

/** `companyId` résolu côté serveur uniquement (tenant de la requête ou membre connecté). */
export async function getSitePrices(siteKey: string, companyId: number): Promise<SitePrices> {
  return mergePrices(priceLinesFor(siteKey) ?? [], await readRows(companyId))
}

/** Prix du site public de la requête courante. */
export async function getPublicSitePrices(siteKey: string): Promise<SitePrices> {
  // Les signaux internes de Next (rendu dynamique, 404) portent un `digest` : ils doivent remonter.
  const tenant = await getCurrentTenant().catch((e: { digest?: string }) => {
    if (e.digest) throw e
    return null
  })
  return tenant ? getSitePrices(siteKey, tenant.id) : defaultPrices(priceLinesFor(siteKey) ?? [])
}
