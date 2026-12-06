"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { parseTracking } from "@/lib/flow/products"
import { copyConsoFields, saveConsoFields } from "@/lib/flow/conso-store"
import { createTrackedProduct, PRODUCTS_FEATURE, rebuyProduct, updateTracking } from "@/lib/flow/store"

export type ActionResult = { ok: boolean; error?: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function revalidate() {
  revalidatePath("/admin/produits")
  revalidatePath("/admin")
}

const MAX_PRICE_CENTS = 10_000_000

function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function purchase(input: { priceCents: number; purchaseDate: string; quantity: number }) {
  if (!validDate(input.purchaseDate)) return null
  return {
    priceCents: Math.min(MAX_PRICE_CENTS, Math.max(0, Math.round(Number(input.priceCents) || 0))),
    purchaseDate: input.purchaseDate,
    quantity: Math.min(1000, Math.max(1, Math.round(Number(input.quantity) || 1))),
  }
}

/** Ajoute (nouvelle ligne d'achat) ou modifie (id) un produit suivi du tenant connecté. */
export async function saveTrackedProductAction(input: {
  id?: number
  name: string
  priceCents: number
  purchaseDate: string
  quantity: number
  containerMl: number
  isConcentrate: boolean
  dilutionParts?: number | null
  usagePerJobMl: number
  alertJobs?: number | null
  serviceIds?: number[]
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!(await canUseFeature(tenant.id, PRODUCTS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }

  const name = String(input.name ?? "").trim().slice(0, 120)
  if (!name) return { ok: false, error: "Le nom du produit est requis." }
  const parsed = parseTracking(input)
  if (!parsed.ok) return parsed

  if (input.id != null) {
    if (!Number.isInteger(input.id)) return { ok: false, error: "Produit introuvable." }
    const ok = await updateTracking(tenant.id, input.id, name, parsed.value)
    if (!ok) return { ok: false, error: "Produit introuvable." }
  } else {
    const p = purchase(input)
    if (!p) return { ok: false, error: "La date d'achat est requise." }
    await createTrackedProduct(tenant.id, { name, ...p }, parsed.value)
  }
  revalidate()
  return { ok: true }
}

/** « J'en ai racheté » pour un produit suivi du tenant connecté. */
export async function rebuyProductAction(input: {
  productId: number
  priceCents: number
  purchaseDate: string
  quantity: number
  finished: boolean
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!(await canUseFeature(tenant.id, PRODUCTS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  const p = purchase(input)
  if (!p) return { ok: false, error: "La date d'achat est requise." }
  if (!Number.isInteger(input.productId)) return { ok: false, error: "Produit introuvable." }
  const ok = await rebuyProduct(tenant.id, input.productId, p, input.finished === true)
  if (!ok) return { ok: false, error: "Produit introuvable." }
  await copyConsoFields(tenant.id, input.productId)
  revalidate()
  return { ok: true }
}

/** L142 — dilution et dose conseillées par le fabricant (fiche produit) du tenant connecté. */
export async function saveProductConsoAction(input: {
  productId: number
  dilutionFabricant?: string | null
  doseConseilleeMl?: number | null
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!(await canUseFeature(tenant.id, PRODUCTS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  if (!Number.isInteger(input.productId)) return { ok: false, error: "Produit introuvable." }
  let ok = false
  try {
    ok = await saveConsoFields(tenant.id, input.productId, input)
  } catch {
    return { ok: false, error: "Bientôt disponible." }
  }
  if (!ok) return { ok: false, error: "Produit introuvable." }
  revalidate()
  return { ok: true }
}
