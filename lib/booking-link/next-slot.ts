import "server-only"

/**
 * L157 — « Prochain créneau » de la page publique. Le moteur de disponibilités
 * existant (`getAvailability`) est appelé tel quel, jour après jour, jusqu'au
 * premier créneau. Aucune règle de réservation n'est recalculée ici.
 */
import { createAvailabilityContext, getAvailability } from "@/lib/booking/availability"
import { addDaysIso, zonedNow } from "@/lib/admin/agenda"
import { timeToMinutes } from "@/lib/booking/slot-times"
import { featuredSlotCard } from "./view"

export const NEXT_SLOT_DAYS = 14
const TIMEOUT_MS = 2500
const CACHE_MS = 60_000
const CACHE_MAX = 500

/** Durée de la prestation conseillée, sinon la plus courte (0 = rien à chercher). */
export function pickSlotDuration(cards: Array<{ popular: boolean; durationMin: number }>): number {
  const usable = cards.filter((c) => c.durationMin > 0)
  const featured = featuredSlotCard(cards)
  if (featured) return featured.durationMin
  return usable.length ? Math.min(...usable.map((c) => c.durationMin)) : 0
}

/** « aujourd'hui 14 h », « demain 9 h », « vendredi 18 déc. 9 h 30 ». */
export function nextSlotLabel(date: string, time: string, today: string): string {
  const [h, m] = time.split(":")
  const hour = `${Number(h)} h${m && m !== "00" ? ` ${m}` : ""}`
  if (date === today) return `aujourd'hui ${hour}`
  if (date === addDaysIso(today, 1)) return `demain ${hour}`
  const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  )
  return `${day} ${hour}`
}

async function search(companyId: number, timezone: string | null, durationMin: number, deadline: number): Promise<string | null> {
  const now = zonedNow(timezone)
  const context = createAvailabilityContext(companyId)
  for (let i = 0; i < NEXT_SLOT_DAYS && Date.now() < deadline; i++) {
    const date = addDaysIso(now.date, i)
    const { slots } = await getAvailability(date, durationMin, 1, context, companyId)
    // Aujourd'hui : jamais une heure déjà passée dans le fuseau de l'entreprise.
    const slot = i === 0 ? slots.find((s) => timeToMinutes(s) > now.minutes) : slots[0]
    if (slot) return nextSlotLabel(date, slot, now.date)
  }
  return null
}

const cache = new Map<string, { at: number; value: Promise<string | null> }>()

/**
 * Libellé du prochain créneau, ou `null` (aucun sous 14 jours, erreur, calcul
 * trop long). `companyId` = tenant de la requête, résolu côté serveur.
 */
export function loadNextSlot(companyId: number, timezone: string | null, durationMin: number): Promise<string | null> {
  if (durationMin <= 0) return Promise.resolve(null)
  const key = `${companyId}:${durationMin}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value

  let timer: ReturnType<typeof setTimeout> | undefined
  const value = Promise.race([
    search(companyId, timezone, durationMin, Date.now() + TIMEOUT_MS).catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), TIMEOUT_MS)
    }),
  ]).finally(() => clearTimeout(timer))
  if (cache.size >= CACHE_MAX) cache.clear()
  cache.set(key, { at: Date.now(), value })
  return value
}
