"use server"

import { revalidatePath } from "next/cache"
import { requireSuperAdmin } from "@/lib/admin"
import { setRelancePaused } from "@/lib/relances/store"

/** L168 — pause individuelle des relances (super-admin seulement). */
export async function setRelancePausedAction(companyId: number, paused: boolean): Promise<{ ok: boolean; error?: string }> {
  await requireSuperAdmin()
  if (!Number.isInteger(companyId) || companyId <= 0) return { ok: false, error: "Entreprise introuvable." }
  try {
    await setRelancePaused(companyId, paused === true)
  } catch {
    return { ok: false, error: "Réglage non enregistré. Réessayez dans un instant." }
  }
  revalidatePath("/super-admin")
  revalidatePath(`/super-admin/clients/${companyId}`)
  return { ok: true }
}
