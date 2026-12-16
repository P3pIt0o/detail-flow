import "server-only"
import { and, eq, max } from "drizzle-orm"
import { db } from "@/lib/db"
import { options, services } from "@/lib/db/schema"

/**
 * Ordre des prestations et des options (`sortOrder`), toujours borné à UNE
 * entreprise. `companyId` doit venir de la session admin, jamais du navigateur.
 */
type OrderedTable = typeof services | typeof options

/** Rang d'un nouvel élément : après tous ceux de l'entreprise. */
async function nextSortOrder(table: OrderedTable, companyId: number): Promise<number> {
  const [row] = await db
    .select({ value: max(table.sortOrder) })
    .from(table)
    .where(eq(table.companyId, companyId))
  return (row?.value ?? 0) + 1
}

/**
 * Applique `sortOrder` = position dans `orderedIds`, en une transaction.
 * La liste doit contenir EXACTEMENT les éléments de l'entreprise (masqués
 * compris) : id étranger, doublon ou liste périmée → `false`, rien n'est écrit.
 */
async function reorder(table: OrderedTable, companyId: number, orderedIds: number[]): Promise<boolean> {
  if (!Array.isArray(orderedIds) || !orderedIds.every(Number.isInteger)) return false
  const unique = new Set(orderedIds)
  if (unique.size !== orderedIds.length) return false

  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: table.id })
      .from(table)
      .where(eq(table.companyId, companyId))
      .for("update")

    if (rows.length !== unique.size || !rows.every((r) => unique.has(r.id))) return false

    for (const [index, id] of orderedIds.entries()) {
      await tx
        .update(table)
        .set({ sortOrder: index + 1 })
        .where(and(eq(table.id, id), eq(table.companyId, companyId)))
    }
    return true
  })
}

export const nextServiceSortOrder = (companyId: number) => nextSortOrder(services, companyId)
export const nextOptionSortOrder = (companyId: number) => nextSortOrder(options, companyId)
export const reorderCompanyServices = (companyId: number, orderedIds: number[]) => reorder(services, companyId, orderedIds)
export const reorderCompanyOptions = (companyId: number, orderedIds: number[]) => reorder(options, companyId, orderedIds)
