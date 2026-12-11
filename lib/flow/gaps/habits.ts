/**
 * L152 — « le cerveau » : habitudes d'un client calculées à la volée depuis ses rendez-vous
 * passés (rien n'est stocké par client). Fichier PUR.
 */
import { addDaysYmd, contactKey } from "@/lib/flow/automation/rules"
import { GAP_CLIENT_COOLDOWN_DAYS, GAP_DUE_WINDOW_DAYS } from "./rules"

/** Une prestation d'un rendez-vous (une ligne par prestation). */
export type HabitRow = {
  bookingId: number
  name: string
  email: string
  phone: string
  date: string
  status: string
  serviceId: number | null
  serviceName: string
  vehicleTypeId: number | null
  vehicleTypeName: string
  /** Modèle saisi par le client, sinon vide. */
  vehicleModel: string
}

export type Habit = {
  contact: string
  name: string
  email: string
  phone: string
  serviceId: number
  serviceName: string
  vehicleTypeId: number
  vehicleLabel: string
  lastVisit: string
  /** Écart médian entre visites (jours) ; null avec une seule visite. */
  rhythmDays: number | null
  /** Dernier passage + rythme ; null sans rythme. */
  nextDue: string | null
}

const DAY = 86_400_000
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY)

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

/** Élision devant voyelle seulement (« de la Honda », « de la Yaris » restent). */
const ofVehicle = (model: string) => (/^[aàâeéèêiîïoôuù]/i.test(model) ? `de l'${model}` : `de la ${model}`)

/** Valeur la plus fréquente ; à égalité, la plus récente (`rows` triées de la plus ancienne à la plus récente). */
function mostFrequent<T>(rows: T[], key: (r: T) => string | number): T | null {
  const counts = new Map<string | number, { n: number; last: T }>()
  for (const r of rows) {
    const c = counts.get(key(r))
    counts.set(key(r), { n: (c?.n ?? 0) + 1, last: r })
  }
  let best: { n: number; last: T } | null = null
  for (const c of counts.values()) if (!best || c.n >= best.n) best = c
  return best?.last ?? null
}

/**
 * Habitudes par client (clé = e-mail ou mobile normalisé). Seules les prestations TERMINÉES comptent ;
 * `upcoming` = clients ayant déjà un rendez-vous à venir (exclus des offres).
 */
export function computeHabits(rows: HabitRow[], today: string): { habits: Habit[]; upcoming: Set<string> } {
  const byClient = new Map<string, HabitRow[]>()
  const upcoming = new Set<string>()
  for (const r of rows) {
    const contact = contactKey(r.email, r.phone)
    if (!contact) continue
    if ((r.status === "confirmed" || r.status === "pending_deposit") && r.date >= today) upcoming.add(contact)
    if (r.status === "completed" && r.date <= today) byClient.set(contact, [...(byClient.get(contact) ?? []), r])
  }
  const habits: Habit[] = []
  for (const [contact, list] of byClient) {
    list.sort((a, b) => (a.date === b.date ? a.bookingId - b.bookingId : a.date < b.date ? -1 : 1))
    const withService = list.filter((r) => r.serviceId != null)
    const top = mostFrequent(withService, (r) => r.serviceId as number)
    if (!top) continue
    const sameService = withService.filter((r) => r.serviceId === top.serviceId && r.vehicleTypeId != null)
    const vehicle = mostFrequent(sameService, (r) => r.vehicleTypeId as number)
    if (!vehicle) continue
    const visits = [...new Set(list.map((r) => r.date))]
    const gaps = visits.slice(1).map((d, i) => days(visits[i], d))
    const rhythmDays = median(gaps)
    const lastVisit = visits[visits.length - 1]
    const latest = list[list.length - 1]
    habits.push({
      contact,
      name: latest.name,
      email: latest.email,
      phone: latest.phone,
      serviceId: top.serviceId as number,
      serviceName: top.serviceName,
      vehicleTypeId: vehicle.vehicleTypeId as number,
      // Complément de phrase : sans modèle saisi, rien (jamais le nom du gabarit, « de la SUV / 4x4 »).
      vehicleLabel: vehicle.vehicleModel.trim() ? ofVehicle(vehicle.vehicleModel.trim()) : "",
      lastVisit,
      rhythmDays,
      nextDue: rhythmDays != null ? addDaysYmd(lastVisit, rhythmDays) : null,
    })
  }
  return { habits, upcoming }
}

/**
 * Destinataires : prochain passage proche ou dépassé d'abord ; à défaut, clients venus une seule fois il y a
 * plus de 30 jours (sans rythme connu). Exclus : rendez-vous à venir, désinscrits, offre reçue depuis 30 jours.
 */
export function rankRecipients(
  habits: Habit[],
  o: { today: string; upcoming: ReadonlySet<string>; optedOut: ReadonlySet<string>; recentlyOffered: ReadonlySet<string>; limit: number },
): Habit[] {
  const horizon = addDaysYmd(o.today, GAP_DUE_WINDOW_DAYS)
  const oldEnough = addDaysYmd(o.today, -GAP_CLIENT_COOLDOWN_DAYS)
  const ok = habits.filter((h) => !o.upcoming.has(h.contact) && !o.optedOut.has(h.contact) && !o.recentlyOffered.has(h.contact))
  const due = ok.filter((h) => h.nextDue != null && h.nextDue <= horizon).sort((a, b) => (a.nextDue! < b.nextDue! ? -1 : a.nextDue! > b.nextDue! ? 1 : 0))
  const filler = ok.filter((h) => h.nextDue == null && h.lastVisit <= oldEnough).sort((a, b) => (a.lastVisit < b.lastVisit ? -1 : 1))
  return [...due, ...filler].slice(0, Math.max(0, o.limit))
}
