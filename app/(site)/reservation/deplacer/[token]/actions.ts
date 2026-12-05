"use server"

/**
 * L137 — choix d'un nouveau créneau par le client final (non authentifié). Le
 * tenant vient du serveur, l'autorité est le jeton ; le navigateur ne fournit que
 * le rang du créneau parmi ceux enregistrés.
 */
import { redirect } from "next/navigation"
import { resolveRequestTenant } from "@/lib/tenant"
import { withTenant } from "@/lib/tenant-link"
import { chooseRescheduleSlot } from "@/lib/booking/reschedule"

export async function chooseSlotAction(token: string, formData: FormData): Promise<void> {
  const tenant = await resolveRequestTenant()
  const index = Number(formData.get("creneau") ?? Number.NaN)
  const r = tenant ? await chooseRescheduleSlot(tenant.id, token, index) : null
  const state = r?.ok ? "fait=1" : "refus=1"
  redirect(withTenant(`/reservation/deplacer/${encodeURIComponent(token)}?${state}`, tenant?.slug ?? null))
}
