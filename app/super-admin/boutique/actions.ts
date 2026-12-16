"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { requireSuperAdmin } from "@/lib/admin"
import { grantPartnerAccess, revokePartnerAccess, takeLinkFailure } from "@/lib/shop/partner"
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

const ACCESS_TABLE_MISSING: ShopActionState = {
  ok: false,
  error: "La table des accès n'existe pas encore : appliquez la migration l172-acces-partenaires.",
}

/** L172 — envoie le lien de connexion depuis l'origine de la requête. Faux si l'e-mail n'est pas parti. */
async function sendInvitation(email: string): Promise<boolean> {
  const incoming = await headers()
  const host = incoming.get("host") ?? ""
  const origin = incoming.get("origin") ?? `https://${host}`
  takeLinkFailure(email)
  // Chargé à l'envoi seulement : le catalogue n'a pas besoin de l'authentification.
  const { auth } = await import("@/lib/auth")
  const res = await auth.handler(
    new Request(`${origin}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        host,
        "x-forwarded-for": incoming.get("x-forwarded-for") ?? "",
      },
      body: JSON.stringify({ email, callbackURL: "/partenaire", errorCallbackURL: "/partenaire" }),
    }),
  )
  return !takeLinkFailure(email) && res.ok
}

/** L172 — « Donner un accès » (même adresse chez le même partenaire : invitation renvoyée). */
export async function grantPartnerAccessAction(
  _prev: ShopActionState | null,
  formData: FormData,
): Promise<ShopActionState> {
  await requireSuperAdmin()
  const partnerId = parseId(formData.get("partnerId"))
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  const firstName = String(formData.get("firstName") ?? "").trim()
  if (partnerId === null) return { ok: false, error: "Partenaire introuvable." }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "L'adresse e-mail est invalide." }
  }
  if (!firstName || firstName.length > 60) return { ok: false, error: "Indiquez le prénom (60 caractères au plus)." }
  try {
    const refused = await grantPartnerAccess(partnerId, email, firstName)
    if (refused) return { ok: false, error: refused }
  } catch (e) {
    if (isMissingShopTable(e)) return ACCESS_TABLE_MISSING
    throw e
  }
  revalidatePath(PATH)
  if (!(await sendInvitation(email))) {
    return {
      ok: false,
      error: "L'accès est créé mais l'e-mail n'est pas parti. Réessayez dans une minute avec la même adresse.",
    }
  }
  return { ok: true, message: `Invitation envoyée à ${email}.` }
}

/** L172 — « Retirer l'accès » : effet immédiat. */
export async function revokePartnerAccessAction(rawPartnerId: unknown, userId: unknown): Promise<ShopActionState> {
  await requireSuperAdmin()
  const partnerId = parseId(rawPartnerId)
  if (partnerId === null || typeof userId !== "string") return { ok: false, error: "Demande invalide." }
  try {
    if (!(await revokePartnerAccess(partnerId, userId))) return { ok: false, error: "Accès introuvable." }
  } catch (e) {
    if (isMissingShopTable(e)) return ACCESS_TABLE_MISSING
    throw e
  }
  revalidatePath(PATH)
  return { ok: true, message: "Accès retiré." }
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
