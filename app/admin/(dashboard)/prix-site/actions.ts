"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { db } from "@/lib/db"
import { customSitePrices } from "@/lib/db/schema"
import { parseEuros, shownNote, validatePrice, type PriceKind } from "@/lib/custom-sites/prices"
import { getSitePrices, priceLinesFor } from "@/lib/custom-sites/prices.server"

export async function saveSitePrice(input: {
  cle: string
  priceKind: PriceKind
  amount: string
  note: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { tenant } = await requireCompanyMember(["OWNER", "ADMIN"])
  // La clé reçue doit appartenir au site de CETTE entreprise.
  const line = priceLinesFor(tenant.customSiteKey)?.find((l) => l.key === input.cle)
  if (!line) return { ok: false, error: "Ce prix n'existe pas sur votre site." }
  // Note d'origine renvoyée telle quelle : on ne la fige pas, elle continue de suivre les prix.
  // Une note personnalisée ou vidée, déjà enregistrée, est gardée telle qu'envoyée.
  const prices = line.original ? await getSitePrices(tenant.customSiteKey!.trim(), tenant.id) : null
  const untouched = prices && prices[line.key].note === line.def.note && String(input.note).trim() === shownNote(line, prices)
  const checked = validatePrice(line, {
    priceKind: input.priceKind,
    priceCents: parseEuros(input.amount),
    note: untouched ? line.def.note : input.note,
  })
  if (!checked.ok) return checked
  const value = { ...checked.value, updatedAt: new Date() }
  try {
    await db
      .insert(customSitePrices)
      .values({ companyId: tenant.id, cle: line.key, ...value })
      .onConflictDoUpdate({ target: [customSitePrices.companyId, customSitePrices.cle], set: value })
  } catch {
    return { ok: false, error: "Enregistrement impossible pour le moment. Réessayez dans quelques minutes." }
  }
  revalidatePath("/", "layout")
  return { ok: true }
}
