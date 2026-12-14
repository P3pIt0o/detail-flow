import "server-only"
import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { shopClicks, shopPartners, shopProducts } from "@/lib/db/schema"
import type { ShopOfferDraft } from "@/lib/shop/types"

/**
 * L111 — Boutique : accès base.
 *
 * Le catalogue (partenaires, produits) est PLATEFORME (aucune colonne tenant) :
 * lecture seule pour les detailers, écriture réservée au super-admin (les
 * actions appellent `requireSuperAdmin()` avant toute fonction d'écriture).
 * `shop_clicks.companyId` vient toujours de la session (jamais du navigateur).
 */

export type VisibleOffer = {
  id: number
  partnerId: number
  partnerName: string
  category: string
  name: string
  imagePathname: string | null
  publicPriceCents: number | null
  memberPriceCents: number | null
  discountBps: number | null
  promoCode: string | null
  url: string
  endsOn: string | null
}

export function isMissingShopTable(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return (e?.code ?? e?.cause?.code) === "42P01"
}

const offerFields = {
  id: shopProducts.id,
  partnerId: shopProducts.partnerId,
  partnerName: shopPartners.name,
  category: shopProducts.category,
  name: shopProducts.name,
  imagePathname: shopProducts.imagePathname,
  publicPriceCents: shopProducts.publicPriceCents,
  memberPriceCents: shopProducts.memberPriceCents,
  discountBps: shopProducts.discountBps,
  promoCode: shopProducts.promoCode,
  url: shopProducts.url,
  endsOn: shopProducts.endsOn,
}

/** Même règle que `isOfferVisible` (lib/shop/types), en SQL. */
function visibleWhere(today: string) {
  return and(
    eq(shopProducts.active, true),
    eq(shopPartners.active, true),
    or(isNull(shopProducts.endsOn), gte(shopProducts.endsOn, today)),
  )
}

export async function listVisibleOffers(today: string): Promise<VisibleOffer[]> {
  return db
    .select(offerFields)
    .from(shopProducts)
    .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
    .where(visibleWhere(today))
    .orderBy(asc(shopProducts.name), asc(shopProducts.id))
}

/**
 * Au moins une offre visible ? Lu par le menu de TOUTES les pages pro : ne lève
 * jamais (table absente avant migration, base indisponible…) → false + journal.
 */
export async function hasVisibleOffers(today: string): Promise<boolean> {
  try {
    const rows = await db
      .select({ id: shopProducts.id })
      .from(shopProducts)
      .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
      .where(visibleWhere(today))
      .limit(1)
    return rows.length > 0
  } catch (e) {
    console.error(
      isMissingShopTable(e) ? "[boutique] tables absentes (migration L111 non appliquée)" : "[boutique] lecture impossible",
      e,
    )
    return false
  }
}

export async function getVisibleOffer(id: number, today: string): Promise<VisibleOffer | null> {
  if (!Number.isInteger(id) || id <= 0) return null
  const [row] = await db
    .select(offerFields)
    .from(shopProducts)
    .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
    .where(and(eq(shopProducts.id, id), visibleWhere(today)))
    .limit(1)
  return row ?? null
}

/** Photo rattachée à une offre ACTUELLEMENT visible (seules celles-là sont servies aux detailers). */
export async function isVisibleShopImage(pathname: string, today: string): Promise<boolean> {
  const rows = await db
    .select({ id: shopProducts.id })
    .from(shopProducts)
    .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
    .where(and(eq(shopProducts.imagePathname, pathname), visibleWhere(today)))
    .limit(1)
  return rows.length > 0
}

/** Photo rattachée à un produit du catalogue (aperçu super-admin). */
export async function isCatalogImage(pathname: string): Promise<boolean> {
  const rows = await db
    .select({ id: shopProducts.id })
    .from(shopProducts)
    .where(eq(shopProducts.imagePathname, pathname))
    .limit(1)
  return rows.length > 0
}

export async function recordShopClick(input: { productId: number; partnerId: number; companyId: number }): Promise<void> {
  await db.insert(shopClicks).values(input)
}

/* --------------------------- Super-admin --------------------------------- */

export type AdminPartner = { id: number; name: string; active: boolean }
export type AdminProduct = VisibleOffer & { active: boolean; partnerActive: boolean }

export async function listPartners(): Promise<AdminPartner[]> {
  return db
    .select({ id: shopPartners.id, name: shopPartners.name, active: shopPartners.active })
    .from(shopPartners)
    .orderBy(asc(shopPartners.name), asc(shopPartners.id))
}

export async function listProductsAdmin(): Promise<AdminProduct[]> {
  return db
    .select({ ...offerFields, active: shopProducts.active, partnerActive: shopPartners.active })
    .from(shopProducts)
    .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
    .orderBy(asc(shopProducts.name), asc(shopProducts.id))
}

export async function partnerExists(id: number): Promise<boolean> {
  const rows = await db.select({ id: shopPartners.id }).from(shopPartners).where(eq(shopPartners.id, id)).limit(1)
  return rows.length > 0
}

export async function createPartner(name: string): Promise<number> {
  const [row] = await db.insert(shopPartners).values({ name }).returning({ id: shopPartners.id })
  return row.id
}

export async function renamePartner(id: number, name: string): Promise<boolean> {
  const rows = await db
    .update(shopPartners)
    .set({ name, updatedAt: new Date() })
    .where(eq(shopPartners.id, id))
    .returning({ id: shopPartners.id })
  return rows.length > 0
}

export async function setPartnerActive(id: number, active: boolean): Promise<boolean> {
  const rows = await db
    .update(shopPartners)
    .set({ active, updatedAt: new Date() })
    .where(eq(shopPartners.id, id))
    .returning({ id: shopPartners.id })
  return rows.length > 0
}

export async function createProduct(draft: ShopOfferDraft): Promise<number> {
  const [row] = await db.insert(shopProducts).values(draft).returning({ id: shopProducts.id })
  return row.id
}

export async function updateProduct(id: number, draft: ShopOfferDraft): Promise<boolean> {
  const rows = await db
    .update(shopProducts)
    .set({ ...draft, updatedAt: new Date() })
    .where(eq(shopProducts.id, id))
    .returning({ id: shopProducts.id })
  return rows.length > 0
}

export async function setProductActive(id: number, active: boolean): Promise<boolean> {
  const rows = await db
    .update(shopProducts)
    .set({ active, updatedAt: new Date() })
    .where(eq(shopProducts.id, id))
    .returning({ id: shopProducts.id })
  return rows.length > 0
}

/** L171 — n'écrit que si l'article n'a toujours pas de photo. */
export async function setProductImageIfMissing(id: number, imagePathname: string): Promise<boolean> {
  const rows = await db
    .update(shopProducts)
    .set({ imagePathname, updatedAt: new Date() })
    .where(and(eq(shopProducts.id, id), isNull(shopProducts.imagePathname)))
    .returning({ id: shopProducts.id })
  return rows.length > 0
}

export type ClickStatRow = {
  id: number
  name: string
  clicks30: number
  companies30: number
  clicksTotal: number
  companiesTotal: number
}

/** Clics et entreprises distinctes, par partenaire et par produit, sur 30 jours et au total. */
export async function getClickStats(now = new Date()): Promise<{ byPartner: ClickStatRow[]; byProduct: ClickStatRow[] }> {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const recent = sql`${shopClicks.createdAt} >= ${since}::timestamptz AT TIME ZONE 'UTC'`
  const fields = {
    clicks30: sql<number>`count(${shopClicks.id}) filter (where ${recent})`.mapWith(Number),
    companies30: sql<number>`count(distinct ${shopClicks.companyId}) filter (where ${recent})`.mapWith(Number),
    clicksTotal: sql<number>`count(${shopClicks.id})`.mapWith(Number),
    companiesTotal: sql<number>`count(distinct ${shopClicks.companyId})`.mapWith(Number),
  }
  const byPartner = await db
    .select({ id: shopPartners.id, name: shopPartners.name, ...fields })
    .from(shopPartners)
    .leftJoin(shopClicks, eq(shopClicks.partnerId, shopPartners.id))
    .groupBy(shopPartners.id, shopPartners.name)
    .orderBy(asc(shopPartners.name), asc(shopPartners.id))
  const byProduct = await db
    .select({ id: shopProducts.id, name: shopProducts.name, ...fields })
    .from(shopProducts)
    .leftJoin(shopClicks, eq(shopClicks.productId, shopProducts.id))
    .groupBy(shopProducts.id, shopProducts.name)
    .orderBy(asc(shopProducts.name), asc(shopProducts.id))
  return { byPartner, byProduct }
}
