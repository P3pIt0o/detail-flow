import "server-only"
import { and, eq, ne, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies, companyDomains } from "@/lib/db/schema"
import type { Tenant } from "@/lib/tenant"
import { isWithinGrace, type CustomDomainStatus } from "./shared"

/**
 * L92 — accès à la table `company_domains`.
 * Toute lecture/écriture d'un tenant filtre par `companyId` (fourni par le serveur).
 * Seules les fonctions `list*` (cron plateforme) et `findActiveTenantByDomain`
 * (résolution de l'hôte) sont transverses ; elles ne renvoient jamais de donnée
 * d'une ligne non ACTIVE.
 */

export type CompanyDomainRow = {
  id: number
  companyId: number
  domain: string
  status: CustomDomainStatus
  verificationToken: string
  vercelAddedAt: Date | null
  verifiedAt: Date | null
  lastCheckedAt: Date | null
  lastCheckError: string | null
  entitlementLostAt: Date | null
  detachedAt: Date | null
}

export function isMissingTableError(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null
  return (err?.code ?? err?.cause?.code) === "42P01"
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null
  return (err?.code ?? err?.cause?.code) === "23505"
}

const columns = () => ({
  id: companyDomains.id,
  companyId: companyDomains.companyId,
  domain: companyDomains.domain,
  status: companyDomains.status,
  verificationToken: companyDomains.verificationToken,
  vercelAddedAt: companyDomains.vercelAddedAt,
  verifiedAt: companyDomains.verifiedAt,
  lastCheckedAt: companyDomains.lastCheckedAt,
  lastCheckError: companyDomains.lastCheckError,
  entitlementLostAt: companyDomains.entitlementLostAt,
  detachedAt: companyDomains.detachedAt,
})

/** Ligne de l'entreprise (ou null). */
export async function getCompanyDomain(companyId: number): Promise<CompanyDomainRow | null> {
  const [row] = await db.select(columns()).from(companyDomains).where(eq(companyDomains.companyId, companyId)).limit(1)
  return (row as CompanyDomainRow | undefined) ?? null
}

/** Vrai si `domain` est déjà ACTIF pour une AUTRE entreprise. */
export async function isDomainActiveElsewhere(domain: string, companyId: number): Promise<boolean> {
  const rows = await db
    .select({ id: companyDomains.id })
    .from(companyDomains)
    .where(
      and(
        eq(companyDomains.domain, domain),
        eq(companyDomains.status, "ACTIVE"),
        ne(companyDomains.companyId, companyId),
      ),
    )
    .limit(1)
  return rows.length > 0
}

/**
 * Crée ou remplace la saisie de l'entreprise (état PENDING). Le code de vérification
 * existant est conservé (propre à l'entreprise) ; `token` ne sert qu'à la création.
 */
export async function upsertPendingDomain(companyId: number, domain: string, token: string, now: Date): Promise<void> {
  const reset = {
    domain,
    status: "PENDING",
    vercelAddedAt: null,
    verifiedAt: null,
    lastCheckedAt: null,
    lastCheckError: null,
    entitlementLostAt: null,
    detachedAt: null,
    updatedAt: now,
  }
  await db
    .insert(companyDomains)
    .values({ companyId, verificationToken: token, createdAt: now, ...reset })
    // Jamais d'écrasement d'un domaine devenu ACTIF entre la lecture et l'écriture (course avec le cron).
    .onConflictDoUpdate({ target: companyDomains.companyId, set: reset, setWhere: sql`${companyDomains.status} <> 'ACTIVE'` })
}

/** Enregistre le résultat d'une vérification (null = rien à signaler). */
export async function recordCheck(companyId: number, error: string | null, now: Date): Promise<void> {
  await db
    .update(companyDomains)
    .set({ lastCheckedAt: now, lastCheckError: error, updatedAt: now })
    .where(eq(companyDomains.companyId, companyId))
}

/** Note l'ajout au projet Vercel du domaine EN ATTENTE de cette entreprise. */
export async function markVercelAdded(companyId: number, domain: string, now: Date): Promise<void> {
  await db
    .update(companyDomains)
    .set({ vercelAddedAt: now, updatedAt: now })
    .where(
      and(
        eq(companyDomains.companyId, companyId),
        eq(companyDomains.domain, domain),
        eq(companyDomains.status, "PENDING"),
      ),
    )
}

/**
 * Active le domaine EN ATTENTE de cette entreprise. Renvoie "taken" si l'index
 * unique refuse (une autre entreprise l'a activé entre-temps).
 */
export async function activateDomain(companyId: number, domain: string, now: Date): Promise<"ok" | "taken" | "missing"> {
  try {
    const rows = await db
      .update(companyDomains)
      .set({ status: "ACTIVE", verifiedAt: now, lastCheckedAt: now, lastCheckError: null, updatedAt: now })
      .where(
        and(
          eq(companyDomains.companyId, companyId),
          eq(companyDomains.domain, domain),
          eq(companyDomains.status, "PENDING"),
        ),
      )
      .returning({ id: companyDomains.id })
    return rows.length > 0 ? "ok" : "missing"
  } catch (e) {
    if (isUniqueViolation(e)) return "taken"
    throw e
  }
}

/** Détache le domaine de cette entreprise (ligne conservée). */
export async function detachDomain(companyId: number, now: Date): Promise<void> {
  await db
    .update(companyDomains)
    .set({ status: "DETACHED", detachedAt: now, updatedAt: now })
    .where(eq(companyDomains.companyId, companyId))
}

/** Début (date) ou annulation (null) du délai de grâce après perte du droit. */
export async function setEntitlementLost(companyId: number, at: Date | null, now: Date): Promise<void> {
  await db
    .update(companyDomains)
    .set({ entitlementLostAt: at, updatedAt: now })
    .where(and(eq(companyDomains.companyId, companyId), eq(companyDomains.status, "ACTIVE")))
}

/** Cron plateforme : lignes d'un état donné, les moins récemment vérifiées d'abord. */
export async function listDomainsByStatus(status: CustomDomainStatus, limit: number): Promise<CompanyDomainRow[]> {
  const rows = await db
    .select(columns())
    .from(companyDomains)
    .where(eq(companyDomains.status, status))
    .orderBy(sql`${companyDomains.lastCheckedAt} ASC NULLS FIRST`)
    .limit(limit)
  return rows as CompanyDomainRow[]
}

/**
 * Résolution d'un hôte : l'entreprise dont c'est le domaine ACTIF, droit présent ou
 * perdu depuis moins de 30 jours, entreprise non archivée. Sinon null.
 */
export async function findActiveTenantByDomain(domain: string, now: Date): Promise<Tenant | null> {
  const [row] = await db
    .select({ companyId: companyDomains.companyId, entitlementLostAt: companyDomains.entitlementLostAt })
    .from(companyDomains)
    .where(and(eq(companyDomains.domain, domain), eq(companyDomains.status, "ACTIVE")))
    .limit(1)
  if (!row) return null
  if (!isWithinGrace(row.entitlementLostAt, now)) return null
  const [company] = await db.select().from(companies).where(eq(companies.id, row.companyId)).limit(1)
  if (!company || company.status === "ARCHIVED") return null
  return company
}

/** Domaine ACTIF (et encore servi) de cette entreprise, ou null. */
export async function getActiveDomainForCompany(companyId: number, now: Date): Promise<string | null> {
  const row = await getCompanyDomain(companyId)
  if (!row || row.status !== "ACTIVE" || !isWithinGrace(row.entitlementLostAt, now)) return null
  return row.domain
}
