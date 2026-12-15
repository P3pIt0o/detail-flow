import "server-only"
import { randomUUID } from "crypto"
import { and, asc, desc, eq, ne, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  account,
  companies,
  companyMembers,
  session,
  shopClicks,
  shopPartnerAccess,
  shopPartners,
  shopProducts,
  user,
} from "@/lib/db/schema"
import { isMissingShopTable, type VisibleOffer } from "@/lib/shop/store"
import { isOfferVisible } from "@/lib/shop/types"

/**
 * L172 — espace partenaire : accès base. Le `partnerId` des lectures vient
 * toujours de la session (`requirePartner`), jamais du navigateur.
 */

/** Sous ce nombre d'entreprises différentes, un total n'est pas affiché. */
export const MIN_COMPANIES = 3

export type PartnerAccess = { partnerId: number; partnerName: string }

/** Table absente (avant migration) → null : inscription et connexion existantes inchangées. */
async function beforeMigration<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (!isMissingShopTable(e)) throw e
    return fallback
  }
}

export async function getPartnerAccess(userId: string): Promise<PartnerAccess | null> {
  return beforeMigration(async () => {
    const [row] = await db
      .select({ partnerId: shopPartners.id, partnerName: shopPartners.name })
      .from(shopPartnerAccess)
      .innerJoin(shopPartners, eq(shopPartners.id, shopPartnerAccess.partnerId))
      .where(eq(shopPartnerAccess.userId, userId))
      .limit(1)
    return row ?? null
  }, null)
}

export async function findPartnerByEmail(email: string): Promise<{ partnerName: string; name: string } | null> {
  return beforeMigration(async () => {
    const [row] = await db
      .select({ partnerName: shopPartners.name, name: user.name })
      .from(shopPartnerAccess)
      .innerJoin(user, eq(user.id, shopPartnerAccess.userId))
      .innerJoin(shopPartners, eq(shopPartners.id, shopPartnerAccess.partnerId))
      .where(eq(user.email, email.trim().toLowerCase()))
      .limit(1)
    return row ?? null
  }, null)
}

/** Un partenaire ne doit être ni membre d'une entreprise ni super-admin. */
export async function hasCompanyOrSuperAdmin(userId: string): Promise<boolean> {
  const [account] = await db.select({ superAdmin: user.superAdmin }).from(user).where(eq(user.id, userId)).limit(1)
  if (!account || account.superAdmin) return true
  const rows = await db
    .select({ id: companyMembers.id })
    .from(companyMembers)
    .where(eq(companyMembers.userId, userId))
    .limit(1)
  return rows.length > 0
}

/* ------------------------------- Vitrine ---------------------------------- */

export type OfferStatus = "Visible" | "Masqué" | "Offre terminée"

export async function listPartnerOffers(
  partnerId: number,
  today: string,
): Promise<{ offer: VisibleOffer; status: OfferStatus }[]> {
  const rows = await db
    .select({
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
      active: shopProducts.active,
      partnerActive: shopPartners.active,
    })
    .from(shopProducts)
    .innerJoin(shopPartners, eq(shopPartners.id, shopProducts.partnerId))
    .where(eq(shopProducts.partnerId, partnerId))
    .orderBy(asc(shopProducts.name), asc(shopProducts.id))
  return rows.map(({ active, partnerActive, ...offer }) => ({
    offer,
    status: !active || !partnerActive
      ? "Masqué"
      : isOfferVisible({ active, partnerActive, endsOn: offer.endsOn }, today)
        ? "Visible"
        : "Offre terminée",
  }))
}

export async function isPartnerImage(partnerId: number, pathname: string): Promise<boolean> {
  const rows = await db
    .select({ id: shopProducts.id })
    .from(shopProducts)
    .where(and(eq(shopProducts.partnerId, partnerId), eq(shopProducts.imagePathname, pathname)))
    .limit(1)
  return rows.length > 0
}

/* ------------------------------- Résultats -------------------------------- */

/** Clics sur [7 jours, 30 jours, depuis le début] ; null = « moins de 3 ». */
export type ClickCells = [number | null, number | null, number | null]

export type PartnerResults = {
  total: ClickCells
  products: { id: number; name: string; clicks: ClickCells }[]
  detailers: number | null
}

export async function getPartnerResults(partnerId: number, now = new Date()): Promise<PartnerResults> {
  const since = (days: number) => {
    const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString()
    return sql`${shopClicks.createdAt} >= ${from}::timestamptz AT TIME ZONE 'UTC'`
  }
  const count = (filter = sql`true`) => ({
    clicks: sql<number>`count(${shopClicks.id}) filter (where ${filter})`.mapWith(Number),
    firms: sql<number>`count(distinct ${shopClicks.companyId}) filter (where ${filter})`.mapWith(Number),
  })
  const [d7, d30, all] = [count(since(7)), count(since(30)), count()]
  const fields = {
    c7: d7.clicks,
    f7: d7.firms,
    c30: d30.clicks,
    f30: d30.firms,
    cAll: all.clicks,
    fAll: all.firms,
  }
  const show = (clicks: number, firms: number) => (firms >= MIN_COMPANIES ? clicks : null)
  const cells = (r: Record<keyof typeof fields, number>): ClickCells => [
    show(r.c7, r.f7),
    show(r.c30, r.f30),
    show(r.cAll, r.fAll),
  ]

  const [total] = await db.select(fields).from(shopClicks).where(eq(shopClicks.partnerId, partnerId))
  const rows = await db
    .select({ id: shopProducts.id, name: shopProducts.name, ...fields })
    .from(shopProducts)
    // Un article repris à un autre partenaire ne montre pas les clics d'avant.
    .leftJoin(shopClicks, and(eq(shopClicks.productId, shopProducts.id), eq(shopClicks.partnerId, partnerId)))
    .where(eq(shopProducts.partnerId, partnerId))
    .groupBy(shopProducts.id, shopProducts.name)
    .orderBy(asc(shopProducts.name), asc(shopProducts.id))
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(companies)
    .where(ne(companies.status, "ARCHIVED"))

  const products = rows.map((r) => ({ id: r.id, name: r.name, clicks: cells(r) }))
  // Les plus consultés en premier ; le tri ne porte que sur des chiffres affichés.
  products.sort((a, b) => (b.clicks[2] ?? -1) - (a.clicks[2] ?? -1))
  return { total: cells(total), products, detailers: n >= MIN_COMPANIES ? n : null }
}

/* ------------------------- Accès (super-admin) ---------------------------- */

export type PartnerAccessRow = { userId: string; partnerId: number; email: string; name: string }

export async function listPartnerAccesses(): Promise<PartnerAccessRow[]> {
  return db
    .select({ userId: user.id, partnerId: shopPartnerAccess.partnerId, email: user.email, name: user.name })
    .from(shopPartnerAccess)
    .innerJoin(user, eq(user.id, shopPartnerAccess.userId))
    .orderBy(desc(shopPartnerAccess.createdAt), asc(user.email))
}

/**
 * Ouvre l'accès d'une adresse à UN partenaire. Le compte est créé non vérifié :
 * le premier lien de connexion prouve l'adresse (et révoque tout mot de passe
 * posé avant par un tiers). Renvoie un message d'erreur, ou null.
 */
export async function grantPartnerAccess(partnerId: number, email: string, firstName: string): Promise<string | null> {
  const reserved = (process.env.SUPER_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase())
  if (reserved.includes(email)) return "Cette adresse est réservée à l'administration."

  return db.transaction(async (tx) => {
    const [partner] = await tx.select({ id: shopPartners.id }).from(shopPartners).where(eq(shopPartners.id, partnerId))
    if (!partner) return "Partenaire introuvable."

    const [existing] = await tx
      .select({ id: user.id, superAdmin: user.superAdmin, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.email, email))
    if (existing) {
      if (existing.superAdmin) return "Cette adresse est réservée à l'administration."
      const [member] = await tx
        .select({ id: companyMembers.id })
        .from(companyMembers)
        .where(eq(companyMembers.userId, existing.id))
        .limit(1)
      if (member) return "Cette adresse est déjà utilisée par un detailer. Choisissez-en une autre."
      const [access] = await tx
        .select({ partnerId: shopPartnerAccess.partnerId })
        .from(shopPartnerAccess)
        .where(eq(shopPartnerAccess.userId, existing.id))
      if (access) return access.partnerId === partnerId ? null : "Cette adresse a déjà accès à un autre partenaire."
      // Adresse jamais prouvée : un tiers a pu poser ce mot de passe, seul le lien doit ouvrir l'espace.
      if (!existing.emailVerified) {
        await tx.delete(account).where(and(eq(account.userId, existing.id), eq(account.providerId, "credential")))
        await tx.delete(session).where(eq(session.userId, existing.id))
      }
      await tx.insert(shopPartnerAccess).values({ userId: existing.id, partnerId })
      return null
    }

    const userId = randomUUID()
    await tx.insert(user).values({ id: userId, name: firstName, email, emailVerified: false })
    await tx.insert(shopPartnerAccess).values({ userId, partnerId })
    return null
  })
}

export async function revokePartnerAccess(partnerId: number, userId: string): Promise<boolean> {
  const rows = await db
    .delete(shopPartnerAccess)
    .where(and(eq(shopPartnerAccess.partnerId, partnerId), eq(shopPartnerAccess.userId, userId)))
    .returning({ userId: shopPartnerAccess.userId })
  return rows.length > 0
}

/* ------------------------------ Invitation -------------------------------- */

// L'envoi ne lève jamais (réponse de connexion identique pour toute adresse) :
// l'échec est noté ici pour que le super-admin en soit averti.
// shortcut: état en mémoire du processus (même requête que l'invitation), à passer en base si l'envoi devient asynchrone.
const failedLinks = new Set<string>()
export function markLinkFailed(email: string): void {
  failedLinks.add(email)
}
export function takeLinkFailure(email: string): boolean {
  return failedLinks.delete(email)
}
