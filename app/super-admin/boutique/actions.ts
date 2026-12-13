"use server"

import { revalidatePath } from "next/cache"
import { requireSuperAdmin } from "@/lib/admin"
import { importMissingPhotos, importSummary } from "@/lib/shop/photo-import"
import {
  createPartner,
  createProduct,
  isMissingShopTable,
  partnerExists,
  renamePartner,
  setPartnerActive,
  setProductActive,
  updateProduct,
} from "@/lib/shop/store"
import {
  parseEurosToCents,
  parsePercentToBps,
  validateOfferInput,
  validatePartnerName,
  type ShopOfferInput,
} from "@/lib/shop/types"

/* -------------------------------------------------------------------------- */
/*  L111 — catalogue de la boutique. TOUTES commencent par requireSuperAdmin().*/
/*  Pas de suppression : on désactive (l'historique des clics est gardé).      */
/* -------------------------------------------------------------------------- */

export type ShopActionState = { ok: true; message: string } | { ok: false; error: string }

const TABLE_MISSING: ShopActionState = {
  ok: false,
  error: "Les tables de la boutique n'existent pas encore : appliquez la migration boutique-partenaires.",
}

const PATH = "/super-admin/boutique"

function parseId(raw: unknown): number | null {
  const s = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : ""
  return /^\d{1,9}$/.test(s) && Number(s) > 0 ? Number(s) : null
}

async function guarded(run: () => Promise<ShopActionState>): Promise<ShopActionState> {
  try {
    return await run()
  } catch (e) {
    if (isMissingShopTable(e)) return TABLE_MISSING
    throw e
  }
}

/** Ajoute un partenaire (sans id) ou le renomme (avec id). */
export async function savePartnerAction(_prev: ShopActionState | null, formData: FormData): Promise<ShopActionState> {
  await requireSuperAdmin()
  const checked = validatePartnerName(formData.get("name"))
  if (!checked.ok) return checked
  const rawId = formData.get("id")
  const id = rawId ? parseId(rawId) : null
  if (rawId && id === null) return { ok: false, error: "Partenaire introuvable." }
  return guarded(async () => {
    if (id === null) {
      await createPartner(checked.name)
    } else if (!(await renamePartner(id, checked.name))) {
      return { ok: false, error: "Partenaire introuvable." }
    }
    revalidatePath(PATH)
    return { ok: true, message: "Partenaire enregistré." }
  })
}

export async function setPartnerActiveAction(rawId: unknown, active: unknown): Promise<ShopActionState> {
  await requireSuperAdmin()
  const id = parseId(rawId)
  if (id === null || typeof active !== "boolean") return { ok: false, error: "Demande invalide." }
  return guarded(async () => {
    if (!(await setPartnerActive(id, active))) return { ok: false, error: "Partenaire introuvable." }
    revalidatePath(PATH)
    return { ok: true, message: active ? "Partenaire réactivé." : "Partenaire désactivé." }
  })
}

/** Lit le formulaire produit. Les montants sont convertis sans virgule flottante. */
function readProductForm(formData: FormData): { ok: true; input: ShopOfferInput } | { ok: false; error: string } {
  const text = (k: string) => {
    const v = formData.get(k)
    return typeof v === "string" ? v.trim() : ""
  }
  const publicPrice = parseEurosToCents(text("publicPrice"))
  if (publicPrice === "invalid") return { ok: false, error: "Le prix public est invalide (ex. 24,90)." }
  const memberPrice = parseEurosToCents(text("memberPrice"))
  if (memberPrice === "invalid") return { ok: false, error: "Le prix DetailFlow est invalide (ex. 19,90)." }
  const discount = parsePercentToBps(text("discount"))
  if (discount === "invalid") return { ok: false, error: "La remise est invalide (ex. 15 ou 12,5)." }
  return {
    ok: true,
    input: {
      partnerId: parseId(text("partnerId")) ?? 0,
      category: text("category"),
      name: text("name"),
      url: text("url"),
      imagePathname: text("imagePathname") || null,
      publicPriceCents: publicPrice,
      memberPriceCents: memberPrice,
      discountBps: discount,
      promoCode: text("promoCode") || null,
      endsOn: text("endsOn") || null,
    },
  }
}

/** Ajoute un produit (sans id) ou le modifie (avec id). */
export async function saveProductAction(_prev: ShopActionState | null, formData: FormData): Promise<ShopActionState> {
  await requireSuperAdmin()
  const read = readProductForm(formData)
  if (!read.ok) return read
  const checked = validateOfferInput(read.input)
  if (!checked.ok) return checked
  const rawId = formData.get("id")
  const id = rawId ? parseId(rawId) : null
  if (rawId && id === null) return { ok: false, error: "Produit introuvable." }
  return guarded(async () => {
    if (!(await partnerExists(checked.value.partnerId))) return { ok: false, error: "Choisissez un partenaire." }
    if (id === null) {
      await createProduct(checked.value)
    } else if (!(await updateProduct(id, checked.value))) {
      return { ok: false, error: "Produit introuvable." }
    }
    revalidatePath(PATH)
    return { ok: true, message: "Produit enregistré." }
  })
}

export async function setProductActiveAction(rawId: unknown, active: unknown): Promise<ShopActionState> {
  await requireSuperAdmin()
  const id = parseId(rawId)
  if (id === null || typeof active !== "boolean") return { ok: false, error: "Demande invalide." }
  return guarded(async () => {
    if (!(await setProductActive(id, active))) return { ok: false, error: "Produit introuvable." }
    revalidatePath(PATH)
    return { ok: true, message: active ? "Produit réactivé." : "Produit désactivé." }
  })
}

/** L171 — lit chez le partenaire la photo des articles actifs qui n'en ont pas. */
export async function importPartnerPhotosAction(rawId: unknown): Promise<ShopActionState> {
  await requireSuperAdmin()
  const id = parseId(rawId)
  if (id === null) return { ok: false, error: "Demande invalide." }
  return guarded(async () => {
    const result = await importMissingPhotos(id)
    revalidatePath(PATH)
    return { ok: true, message: importSummary(result) }
  })
}
