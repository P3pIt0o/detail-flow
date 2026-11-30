/**
 * L111 — Boutique des detailers : règles PURES (sans I/O).
 *
 * DetailFlow ne vend rien : il présente les offres de fournisseurs partenaires
 * saisies par Clément en super-admin. Montants en centimes entiers, remise en
 * points de base. Aucun prix n'est jamais calculé à partir d'une remise.
 */

export const SHOP_CATEGORIES = [
  { key: "lavage", label: "Lavage" },
  { key: "interieur", label: "Intérieur" },
  { key: "polissage", label: "Polissage" },
  { key: "ceramique", label: "Céramique" },
  { key: "materiel", label: "Matériel" },
  { key: "autre", label: "Autre" },
] as const

export type ShopCategory = (typeof SHOP_CATEGORIES)[number]["key"]

export function isShopCategory(value: unknown): value is ShopCategory {
  return typeof value === "string" && SHOP_CATEGORIES.some((c) => c.key === value)
}

export function shopCategoryLabel(key: string): string {
  return SHOP_CATEGORIES.find((c) => c.key === key)?.label ?? "Autre"
}

export const SHOP_INTRO =
  "Offres de nos fournisseurs partenaires. La commande, le paiement et la livraison se font chez le partenaire."
export const SHOP_BADGE = "Offre partenaire"

/* ----------------------------- Photos ------------------------------------ */

export const SHOP_IMAGE_MAX_BYTES = 2 * 1024 * 1024
export const SHOP_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export const SHOP_IMAGE_PREFIX = "shop/products/"

/** Chemin de photo autorisé : `shop/products/<nom simple>` (aucun sous-dossier, aucun `..`). */
export function isShopImagePath(p: unknown): p is string {
  return typeof p === "string" && /^shop\/products\/[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/.test(p) && !p.includes("..")
}

/* ----------------------------- Visibilité -------------------------------- */

/**
 * Une offre est visible si : produit actif ET partenaire actif ET date de fin
 * vide ou non dépassée (jour inclus). `today` = date du jour à Paris (AAAA-MM-JJ).
 */
export function isOfferVisible(
  o: { active: boolean; partnerActive: boolean; endsOn: string | null },
  today: string,
): boolean {
  return o.active && o.partnerActive && (o.endsOn === null || o.endsOn >= today)
}

/** Date du jour à Paris (AAAA-MM-JJ), indépendante du fuseau du serveur. */
export function shopToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" })
}

/* ----------------------------- Saisie ------------------------------------ */

export type ShopOfferInput = {
  partnerId: number
  category: string
  name: string
  url: string
  imagePathname: string | null
  publicPriceCents: number | null
  memberPriceCents: number | null
  discountBps: number | null
  promoCode: string | null
  endsOn: string | null
}

export type ShopOfferDraft = Omit<ShopOfferInput, "category"> & { category: ShopCategory }

export type ValidationResult = { ok: true; value: ShopOfferDraft } | { ok: false; error: string }

const MAX_CENTS = 10_000_000 // 100 000 € : garde-fou de saisie.

function isPositiveCents(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0 && v <= MAX_CENTS
}

export function isValidIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Lien du partenaire : https uniquement, sans identifiants, adresse conservée telle quelle. */
export function isValidPartnerUrl(raw: string): boolean {
  if (raw.length > 2000 || /\s/.test(raw)) return false
  try {
    const u = new URL(raw)
    return u.protocol === "https:" && Boolean(u.hostname) && !u.username && !u.password && raw.startsWith("https://")
  } catch {
    return false
  }
}

export function validateOfferInput(input: ShopOfferInput): ValidationResult {
  const name = (input.name ?? "").trim()
  if (!name) return { ok: false, error: "Le nom du produit est obligatoire." }
  if (name.length > 120) return { ok: false, error: "Le nom du produit est trop long (120 caractères maximum)." }
  if (!Number.isInteger(input.partnerId) || input.partnerId <= 0) {
    return { ok: false, error: "Choisissez un partenaire." }
  }
  if (!isShopCategory(input.category)) return { ok: false, error: "Choisissez une rubrique." }
  const url = (input.url ?? "").trim()
  if (!isValidPartnerUrl(url)) return { ok: false, error: "Le lien doit commencer par https://." }

  for (const [v, label] of [
    [input.publicPriceCents, "Le prix public"],
    [input.memberPriceCents, "Le prix DetailFlow"],
  ] as const) {
    if (v !== null && !isPositiveCents(v)) return { ok: false, error: `${label} est invalide.` }
  }
  const bps = input.discountBps
  if (bps !== null && !(Number.isInteger(bps) && bps > 0 && bps < 10000)) {
    return { ok: false, error: "La remise doit être comprise entre 0 et 100 %." }
  }
  const code = input.promoCode?.trim() || null
  if (code !== null && code.length > 40) return { ok: false, error: "Le code est trop long (40 caractères maximum)." }

  if (input.memberPriceCents === null && bps === null && code === null) {
    return { ok: false, error: "Indiquez au moins un avantage : prix DetailFlow, remise ou code." }
  }
  if (input.memberPriceCents !== null && bps !== null) {
    return { ok: false, error: "Saisissez un prix DetailFlow OU une remise, pas les deux." }
  }
  if (
    input.memberPriceCents !== null &&
    input.publicPriceCents !== null &&
    input.memberPriceCents >= input.publicPriceCents
  ) {
    return { ok: false, error: "Le prix DetailFlow doit être inférieur au prix public." }
  }
  if (input.endsOn !== null && !isValidIsoDate(input.endsOn)) return { ok: false, error: "La date de fin est invalide." }
  if (input.imagePathname !== null && !isShopImagePath(input.imagePathname)) {
    return { ok: false, error: "La photo est invalide." }
  }

  return {
    ok: true,
    value: {
      partnerId: input.partnerId,
      category: input.category,
      name,
      url,
      imagePathname: input.imagePathname,
      publicPriceCents: input.publicPriceCents,
      memberPriceCents: input.memberPriceCents,
      discountBps: bps,
      promoCode: code,
      endsOn: input.endsOn,
    },
  }
}

export function validatePartnerName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === "string" ? raw.trim() : ""
  if (!name) return { ok: false, error: "Le nom du partenaire est obligatoire." }
  if (name.length > 80) return { ok: false, error: "Le nom du partenaire est trop long (80 caractères maximum)." }
  return { ok: true, name }
}

/* ----------------------------- Conversion des saisies --------------------- */

/** « 12,50 » → 1250. Vide → null. Plus de 2 décimales ou texte → "invalid" (calcul sans virgule flottante). */
export function parseEurosToCents(raw: unknown): number | null | "invalid" {
  const s = typeof raw === "string" ? raw.trim().replace(/\s/g, "") : ""
  if (!s) return null
  const m = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(s)
  if (!m) return "invalid"
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
}

/** « 12,5 » (%) → 1250 points de base. Vide → null. */
export function parsePercentToBps(raw: unknown): number | null | "invalid" {
  const s = typeof raw === "string" ? raw.trim().replace(/\s|%/g, "") : ""
  if (!s) return null
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(s)
  if (!m) return "invalid"
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
}

/** Valeur d'un champ de formulaire pour un montant en centimes (1250 → « 12,50 »). */
export function centsToInput(cents: number | null): string {
  if (cents === null) return ""
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`
}

/** 1250 → « 12,5 ». */
export function bpsToInput(bps: number | null): string {
  if (bps === null) return ""
  const whole = Math.floor(bps / 100)
  const rest = bps % 100
  if (rest === 0) return String(whole)
  return `${whole},${String(rest).padStart(2, "0").replace(/0$/, "")}`
}

/* ----------------------------- Affichage --------------------------------- */

/** 1500 → « −15 % » ; 1250 → « −12,5 % ». */
export function formatDiscount(bps: number): string {
  return `−${bpsToInput(bps)} %`
}

/** « 2026-12-31 » → « 31/12/2026 » (aucune conversion de fuseau). */
export function formatEndsOn(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

/** Range les offres par rubrique, dans l'ordre fixe ; rubrique vide omise. */
export function groupOffersByCategory<T extends { category: string }>(
  offers: T[],
): { key: ShopCategory; label: string; offers: T[] }[] {
  return SHOP_CATEGORIES.map((c) => ({
    key: c.key,
    label: c.label,
    offers: offers.filter((o) => (isShopCategory(o.category) ? o.category : "autre") === c.key),
  })).filter((g) => g.offers.length > 0)
}
