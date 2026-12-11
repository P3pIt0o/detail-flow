import "server-only"

/**
 * L141 — Appliquer / annuler un changement de prix ou de durée. SÉCURITÉ : `cid`
 * vient de la session ; le constat est RECALCULÉ ici (le navigateur n'envoie ni
 * montant ni prestation) ; la prestation est verrouillée et filtrée par `cid`.
 * Les réservations déjà prises ne sont pas touchées.
 */
import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowPriceChanges, servicePrices, services } from "@/lib/db/schema"
import { loadPriceData } from "./facts"
import { buildChange, fingerprint, priceReport, type ChangeField, type ChangeScope, type GridValues, type PriceService } from "./model"
import { bilanTablesReady, getBilanState, updateBilanState } from "./store"

export type ChangeResult = { ok: true } | { ok: false; error: string }

const INSTALLING = "Cette fonction est en cours d'installation. Réessayez dans quelques minutes."
const OUTDATED = "Vos prix ou vos chiffres ont changé depuis l'affichage. Rouvrez le bilan."
const MODIFIED = "Ce prix ou cette durée a été modifié depuis : rien n'a été écrasé. Corrigez-le dans vos prestations."

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Grille du tenant, lignes verrouillées jusqu'à la fin de la transaction. */
async function lockGrid(tx: Tx, cid: number, serviceId: number): Promise<PriceService | null> {
  const [s] = await tx
    .select({ id: services.id, name: services.name, visible: services.visible, basePriceCents: services.basePriceCents, durationMin: services.durationMin })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.companyId, cid)))
    .for("update")
  if (!s) return null
  // service_prices n'a pas de companyId : la prestation vient d'être vérifiée pour ce tenant.
  const rows = await tx.select().from(servicePrices).where(eq(servicePrices.serviceId, s.id)).for("update")
  return { ...s, tariffs: rows.map((r) => ({ vehicleTypeId: r.vehicleTypeId, name: "", priceCents: r.priceCents, durationMin: r.durationMin })) }
}

async function writeGrid(tx: Tx, cid: number, serviceId: number, field: ChangeField, v: GridValues): Promise<void> {
  const column = (value: number) => (field === "price" ? { priceCents: value } : { durationMin: value })
  if (v.base != null) {
    await tx
      .update(services)
      .set(field === "price" ? { basePriceCents: v.base } : { durationMin: v.base })
      .where(and(eq(services.id, serviceId), eq(services.companyId, cid)))
  }
  // service_prices n'a pas de companyId : la prestation a été verrouillée et vérifiée pour ce tenant (lockGrid).
  for (const t of v.tariffs) {
    await tx
      .update(servicePrices)
      .set(column(t.value))
      .where(and(eq(servicePrices.serviceId, serviceId), eq(servicePrices.vehicleTypeId, t.vehicleTypeId)))
  }
}

export async function applyPriceFinding(
  cid: number,
  input: { key: string; scope: ChangeScope; fingerprint: string },
  o: { today: string; now: Date },
): Promise<ChangeResult> {
  if (!(await bilanTablesReady())) return { ok: false, error: INSTALLING }
  const data = await loadPriceData(cid, o.today)
  // Les tarifs d'un gabarit étranger au tenant sont exclus de `data` : même vue pour l'empreinte et le verrou.
  const finding = priceReport(data, await getBilanState(cid), o.now).findings.find((f) => f.key === input.key)
  if (!finding?.change || !("serviceId" in finding)) return { ok: false, error: OUTDATED }
  const { field, delta } = finding.change
  const serviceId = finding.serviceId
  const seen = data.services.find((s) => s.id === serviceId)
  if (!seen || fingerprint(seen, field, delta) !== input.fingerprint) return { ok: false, error: OUTDATED }

  const result = await db.transaction(async (tx): Promise<ChangeResult> => {
    const grid = await lockGrid(tx, cid, serviceId)
    if (!grid) return { ok: false, error: OUTDATED }
    const known = new Set(seen.tariffs.map((t) => t.vehicleTypeId))
    const current = { ...grid, tariffs: grid.tariffs.filter((t) => known.has(t.vehicleTypeId)) }
    if (fingerprint(current, field, delta) !== input.fingerprint) return { ok: false, error: OUTDATED }
    const change = buildChange(current, field, delta, input.scope)
    if (!change) return { ok: false, error: OUTDATED }
    await writeGrid(tx, cid, serviceId, field, change.after)
    await tx.insert(flowPriceChanges).values({ companyId: cid, serviceId, serviceName: seen.name, findingKey: finding.key, field, ...change })
    return { ok: true }
  })
  if (result.ok) {
    await updateBilanState(cid, (s) => ({ ...s, answers: { ...s.answers, [finding.key]: { answer: "accepted", at: o.now.toISOString() } } }))
  }
  return result
}

/** Les valeurs actuelles sont-elles encore exactement celles qui ont été appliquées ? */
function stillApplied(s: PriceService, field: ChangeField, after: GridValues): boolean {
  const base = field === "price" ? s.basePriceCents : s.durationMin
  if (after.base != null && after.base !== base) return false
  return after.tariffs.every((t) => {
    const row = s.tariffs.find((x) => x.vehicleTypeId === t.vehicleTypeId)
    return row != null && (field === "price" ? row.priceCents : row.durationMin) === t.value
  })
}

export async function undoPriceChange(cid: number, changeId: number): Promise<ChangeResult> {
  if (!(await bilanTablesReady())) return { ok: false, error: INSTALLING }
  return db.transaction(async (tx): Promise<ChangeResult> => {
    const [row] = await tx
      .select()
      .from(flowPriceChanges)
      .where(and(eq(flowPriceChanges.id, changeId), eq(flowPriceChanges.companyId, cid), isNull(flowPriceChanges.undoneAt)))
      .for("update")
    if (!row || (row.field !== "price" && row.field !== "duration")) return { ok: false, error: "Ce changement n'est plus annulable." }
    const grid = await lockGrid(tx, cid, row.serviceId)
    if (!grid || !stillApplied(grid, row.field, row.after)) return { ok: false, error: MODIFIED }
    await writeGrid(tx, cid, row.serviceId, row.field, row.before)
    await tx
      .update(flowPriceChanges)
      .set({ undoneAt: new Date() })
      .where(and(eq(flowPriceChanges.id, row.id), eq(flowPriceChanges.companyId, cid)))
    return { ok: true }
  })
}
