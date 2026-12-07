/**
 * L142 — accès base du suivi de consommation. Toute requête filtre par `companyId`, résolu côté
 * serveur par l'appelant. Lectures tolérantes : migration absente → null / vide, jamais d'erreur.
 */
import { and, desc, eq, gte, inArray, isNotNull } from "drizzle-orm"
import { integer, pgTable, serial, text } from "drizzle-orm/pg-core"
import { db } from "@/lib/db"
import { flowProductAlerts, flowProductSettings, flowProductUsages } from "@/lib/db/schema"
import {
  ALERT_VISIBLE_DAYS,
  advisedPureMlPerJob,
  daysLeft,
  gapPct,
  isOverThreshold,
  measuredSavingCents,
  monthlySavingCents,
  parseDilutionParts,
  productKey,
  realPureMlPerJob,
  windowStart,
} from "./conso"
import { getConsoPack } from "./pack"
import { flowProducts, listTrackedProducts } from "./store"

/** Même table physique "products" (voir store.ts) : colonnes de la fiche L142, lues à part pour ne pas casser L131 sans migration. */
const flowProductConso = pgTable("products", {
  id: serial("id").primaryKey(),
  companyId: integer("companyId").notNull(),
  dilutionFabricant: text("dilutionFabricant"),
  doseConseilleeMl: integer("doseConseilleeMl"),
  bankId: text("bankId"),
})

export type ConsoFields = { dilutionFabricant: string | null; doseConseilleeMl: number | null; bankId: string | null }

export async function getConsoFields(companyId: number, exec = db): Promise<Map<number, ConsoFields>> {
  try {
    const rows = await exec.select().from(flowProductConso).where(eq(flowProductConso.companyId, companyId))
    return new Map(rows.map((r) => [r.id, { dilutionFabricant: r.dilutionFabricant, doseConseilleeMl: r.doseConseilleeMl, bankId: r.bankId }]))
  } catch {
    return new Map()
  }
}

/**
 * Enregistre la dilution et la dose conseillées d'un produit suivi du tenant. Champ vide : pré-rempli
 * depuis la banque seulement si `dilution_fabricant` y est renseigné, sinon reste à compléter. false si introuvable.
 */
export async function saveConsoFields(
  companyId: number,
  productId: number,
  input: { dilutionFabricant?: unknown; doseConseilleeMl?: unknown },
  exec = db,
): Promise<boolean> {
  const [p] = await exec
    .select({ name: flowProducts.name })
    .from(flowProducts)
    .where(and(eq(flowProducts.id, productId), eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
    .limit(1)
  if (!p) return false
  let dilution = typeof input.dilutionFabricant === "string" ? input.dilutionFabricant.trim().slice(0, 60) : ""
  let bankId: string | null = null
  if (!dilution) {
    const b = getConsoPack().bankDilution(p.name)
    if (b) {
      bankId = b.bankId
      dilution = b.dilution
    }
  }
  const dose = input.doseConseilleeMl
  const doseMl = typeof dose === "number" && Number.isInteger(dose) && dose > 0 && dose <= 1_000_000 ? dose : null
  const rows = await exec
    .update(flowProductConso)
    .set({ dilutionFabricant: dilution || null, doseConseilleeMl: doseMl, bankId })
    .where(and(eq(flowProductConso.id, productId), eq(flowProductConso.companyId, companyId)))
    .returning({ id: flowProductConso.id })
  return rows.length > 0
}

/** Après un rachat : la nouvelle ligne suivie reprend la fiche de l'ancienne (même tenant, même nom). */
export async function copyConsoFields(companyId: number, oldProductId: number, exec = db): Promise<void> {
  try {
    // Deux lectures (pas de jointure) : les deux vues déclarent la même table physique.
    const [names] = await exec.select({ name: flowProducts.name }).from(flowProducts).where(and(eq(flowProducts.id, oldProductId), eq(flowProducts.companyId, companyId))).limit(1)
    const [f] = await exec.select().from(flowProductConso).where(and(eq(flowProductConso.id, oldProductId), eq(flowProductConso.companyId, companyId))).limit(1)
    if (!names || !f) return
    const old = { name: names.name, f: f.dilutionFabricant, d: f.doseConseilleeMl, b: f.bankId }
    const [fresh] = await exec
      .select({ id: flowProducts.id })
      .from(flowProducts)
      .where(and(eq(flowProducts.companyId, companyId), eq(flowProducts.name, old.name), isNotNull(flowProducts.containerMl)))
      .orderBy(desc(flowProducts.id))
      .limit(1)
    if (!fresh || fresh.id === oldProductId) return
    await exec
      .update(flowProductConso)
      .set({ dilutionFabricant: old.f, doseConseilleeMl: old.d, bankId: old.b })
      .where(and(eq(flowProductConso.id, fresh.id), eq(flowProductConso.companyId, companyId)))
  } catch (err) {
    console.error("[flow] fiche produit non reprise au rachat", err)
  }
}

export async function isConsoEnabled(companyId: number, exec = db): Promise<boolean> {
  try {
    const [row] = await exec.select({ enabled: flowProductSettings.enabled }).from(flowProductSettings).where(eq(flowProductSettings.companyId, companyId)).limit(1)
    return row ? row.enabled : true
  } catch {
    return true
  }
}

export async function setConsoEnabled(companyId: number, enabled: boolean, exec = db): Promise<boolean> {
  try {
    await exec
      .insert(flowProductSettings)
      .values({ companyId, enabled })
      .onConflictDoUpdate({ target: flowProductSettings.companyId, set: { enabled, updatedAt: new Date() } })
    return true
  } catch {
    return false
  }
}

export type ProductAlert = { id: number; kind: string; message: string }

type UsageRow = { productId: number; jobs: number; createdAt: Date }

/** Achats de la fenêtre triés par date (≥ 2) : ml purs par prestation, null si < 5 prestations entre le premier et le dernier. */
function realFor(sorted: { id: number; purchaseDate: string; quantity: number; containerMl: number | null }[], own: UsageRow[], containerMl: number): number | null {
  // Contenance propre à chaque achat ; un ancien bidon terminé (contenance vidée) prend celle du produit suivi.
  const first = sorted[0].purchaseDate
  const last = sorted[sorted.length - 1].purchaseDate
  const jobsBetween = own
    .filter((u) => {
      const d = u.createdAt.toISOString().slice(0, 10)
      return d >= first && d < last
    })
    .reduce((s, u) => s + u.jobs, 0)
  return realPureMlPerJob(sorted.map((r) => ({ date: r.purchaseDate, ml: r.quantity * (r.containerMl ?? containerMl) })), jobsBetween)
}

/** Consommation réelle (ml purs par prestation) par produit suivi, pour la carte. Aucune valeur sous 2 achats / 5 prestations. */
export async function getRealConso(companyId: number, now = new Date(), exec = db): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  try {
    const tracked = await listTrackedProducts(companyId, exec)
    if (!tracked.length) return out
    const purchases = await exec.select().from(flowProducts).where(eq(flowProducts.companyId, companyId))
    const usages = await exec
      .select({ productId: flowProductUsages.productId, jobs: flowProductUsages.jobs, createdAt: flowProductUsages.createdAt })
      .from(flowProductUsages)
      .where(and(eq(flowProductUsages.companyId, companyId), inArray(flowProductUsages.productId, purchases.map((r) => r.id))))
    const start = windowStart(now)
    for (const p of tracked) {
      const key = productKey(p.name)
      const lines = purchases.filter((r) => productKey(r.name) === key)
      const ids = new Set(lines.map((r) => r.id))
      const sorted = lines.filter((r) => r.purchaseDate >= start).sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate))
      if (sorted.length < 2) continue
      const real = realFor(sorted, usages.filter((u) => ids.has(u.productId)), p.containerMl)
      if (real != null) out.set(p.id, real)
    }
  } catch {
    // migration absente : pas de valeur
  }
  return out
}

/** L153 — économies réellement mesurées depuis la première alerte de chaque produit (achats récents seulement). */
export async function loadMeasuredSavingCents(companyId: number, since: Date, exec = db): Promise<number> {
  try {
    const alerts = await exec
      .select({ productKey: flowProductAlerts.productKey, createdAt: flowProductAlerts.createdAt })
      .from(flowProductAlerts)
      .where(and(eq(flowProductAlerts.companyId, companyId), eq(flowProductAlerts.kind, "saving")))
      .orderBy(flowProductAlerts.createdAt)
    if (!alerts.length) return 0
    const purchases = await exec.select().from(flowProducts).where(eq(flowProducts.companyId, companyId))
    const usages = await exec
      .select({ productId: flowProductUsages.productId, jobs: flowProductUsages.jobs, createdAt: flowProductUsages.createdAt })
      .from(flowProductUsages)
      .where(and(eq(flowProductUsages.companyId, companyId), inArray(flowProductUsages.productId, purchases.map((r) => r.id))))
    const first = new Map<string, Date>()
    for (const a of alerts) if (!first.has(a.productKey)) first.set(a.productKey, a.createdAt)
    const recent = since.toISOString().slice(0, 10)
    let total = 0
    for (const [key, at] of first) {
      const lines = purchases.filter((r) => productKey(r.name) === key)
      if (!lines.some((r) => r.purchaseDate >= recent)) continue
      const ids = new Set(lines.map((r) => r.id))
      const container = lines.find((r) => r.containerMl)?.containerMl ?? 0
      total +=
        measuredSavingCents(
          lines.map((r) => ({ date: r.purchaseDate, ml: r.quantity * (r.containerMl ?? container), priceCents: r.priceCents })),
          usages.filter((u) => ids.has(u.productId)).map((u) => ({ date: u.createdAt.toISOString().slice(0, 10), jobs: u.jobs })),
          at.toISOString().slice(0, 10),
        ) ?? 0
    }
    return total
  } catch {
    return 0
  }
}

/**
 * Calcule et enregistre les alertes du jour (économie : une par produit et par mois ; rupture : une par
 * cycle d'achat), puis renvoie celles des 3 derniers jours. Désactivé : aucun calcul. null si la migration manque.
 */
export async function refreshProductAlerts(companyId: number, now = new Date(), exec = db): Promise<{ alerts: ProductAlert[]; enabled: boolean; stockKeys: string[] } | null> {
  try {
    const [setting] = await exec.select({ enabled: flowProductSettings.enabled }).from(flowProductSettings).where(eq(flowProductSettings.companyId, companyId)).limit(1)
    if (setting && !setting.enabled) return { alerts: [], enabled: false, stockKeys: [] }

    const tracked = await listTrackedProducts(companyId, exec)
    if (tracked.length) {
      const fields = await getConsoFields(companyId, exec)
      const purchases = await exec.select().from(flowProducts).where(eq(flowProducts.companyId, companyId))
      const usages = await exec
        .select({ productId: flowProductUsages.productId, jobs: flowProductUsages.jobs, createdAt: flowProductUsages.createdAt })
        .from(flowProductUsages)
        .where(and(eq(flowProductUsages.companyId, companyId), inArray(flowProductUsages.productId, purchases.map((r) => r.id))))
      const start = windowStart(now)
      const period = now.toISOString().slice(0, 7)
      const seen = new Set<string>()
      for (const p of tracked) {
        const key = productKey(p.name)
        if (seen.has(key)) continue
        seen.add(key)
        const lines = purchases.filter((r) => productKey(r.name) === key)
        const ids = new Set(lines.map((r) => r.id))
        const own = usages.filter((u) => ids.has(u.productId))
        const inWindow = lines.filter((r) => r.purchaseDate >= start)
        const sorted = [...inWindow].sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate))
        const jobsInWindow = own.filter((u) => u.createdAt.toISOString().slice(0, 10) >= start).reduce((s, u) => s + u.jobs, 0)

        if (sorted.length >= 2) {
          const real = realFor(sorted, own, p.containerMl)
          const f = fields.get(p.id)
          const advised = advisedPureMlPerJob({
            doseMl: f?.doseConseilleeMl ?? null,
            isConcentrate: p.isConcentrate,
            usedParts: p.dilutionParts,
            advisedParts: parseDilutionParts(f?.dilutionFabricant),
          })
          if (real != null && advised != null) {
            const gap = gapPct(real, advised)
            if (isOverThreshold(gap)) {
              const cents = monthlySavingCents({ real, advised, jobsInWindow, priceCents: sorted[sorted.length - 1].priceCents, containerMl: p.containerMl })
              if (Math.round(cents / 100) >= 1) { // pas d'alerte sans économie chiffrable
                const message = getConsoPack().savingMessage({
                  name: p.name,
                  gapPct: gap,
                  euros: Math.round(cents / 100),
                  advice: getConsoPack().adviceFor(p.name, p.isConcentrate),
                  bank: getConsoPack().findBankEntry(p.name),
                })
                await exec.insert(flowProductAlerts).values({ companyId, productKey: key, kind: "saving", period, message, createdAt: now }).onConflictDoNothing()
              }
            }
          }
        }

        if (p.low) {
          const message = getConsoPack().stockMessage({ name: p.name, jobs: p.remainingJobs, days: daysLeft(p.remainingJobs, jobsInWindow) })
          await exec.insert(flowProductAlerts).values({ companyId, productKey: key, kind: "stock", period: String(p.id), message, createdAt: now }).onConflictDoNothing()
        }
      }
    }

    const since = new Date(now.getTime() - ALERT_VISIBLE_DAYS * 86_400_000)
    const alerts = await exec
      .select({ id: flowProductAlerts.id, kind: flowProductAlerts.kind, message: flowProductAlerts.message, productKey: flowProductAlerts.productKey })
      .from(flowProductAlerts)
      .where(and(eq(flowProductAlerts.companyId, companyId), gte(flowProductAlerts.createdAt, since)))
      .orderBy(desc(flowProductAlerts.createdAt), desc(flowProductAlerts.id))
    // Rupture déjà annoncée pour le cycle d'achat en cours (même passé 3 jours) : le rappel L131 ne revient pas.
    const lowIds = new Set((await listTrackedProducts(companyId, exec)).filter((p) => p.low).map((p) => String(p.id)))
    const stock = await exec
      .select({ productKey: flowProductAlerts.productKey, period: flowProductAlerts.period })
      .from(flowProductAlerts)
      .where(and(eq(flowProductAlerts.companyId, companyId), eq(flowProductAlerts.kind, "stock")))
    return {
      alerts: alerts.map(({ id, kind, message }) => ({ id, kind, message })),
      enabled: true,
      stockKeys: stock.filter((a) => lowIds.has(a.period)).map((a) => a.productKey),
    }
  } catch {
    return null
  }
}
