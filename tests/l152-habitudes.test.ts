import { describe, expect, it } from "vitest"
import { computeHabits, median, rankRecipients, type HabitRow } from "@/lib/flow/gaps/habits"

/** L152 — « le cerveau » : habitudes et choix des clients (fonctions pures). */
const TODAY = "2026-12-07"
let n = 0
function row(email: string, date: string, over: Partial<HabitRow> = {}): HabitRow {
  return {
    bookingId: ++n,
    name: "Julie Martin",
    email,
    phone: "",
    date,
    status: "completed",
    serviceId: 1,
    serviceName: "Lavage complet",
    vehicleTypeId: 10,
    vehicleTypeName: "Citadine",
    vehicleModel: "",
    ...over,
  }
}
const none = new Set<string>()
const opts = (o: Partial<Parameters<typeof rankRecipients>[1]> = {}) => ({ today: TODAY, upcoming: none, optedOut: none, recentlyOffered: none, limit: 10, ...o })

describe("L152 — habitudes", () => {
  it("prestation la plus réservée et son gabarit", () => {
    const rows = [
      row("a@x.fr", "2026-06-01", { serviceId: 2, serviceName: "Polish" }),
      row("a@x.fr", "2026-08-01"),
      row("a@x.fr", "2026-10-01", { vehicleTypeId: 11, vehicleTypeName: "SUV" }),
      row("a@x.fr", "2026-11-01", { vehicleTypeId: 11, vehicleTypeName: "SUV" }),
    ]
    const h = computeHabits(rows, TODAY).habits[0]
    expect(h.serviceId).toBe(1)
    expect(h.vehicleTypeId).toBe(11)
    expect(h.vehicleLabel).toBe("") // sans modèle : jamais « de la SUV », la phrase s'en passe
    expect(h.lastVisit).toBe("2026-11-01")
  })

  it("égalité : la plus récente ; le modèle saisi remplace le gabarit comme libellé", () => {
    const rows = [row("a@x.fr", "2026-06-01", { serviceId: 2, serviceName: "Polish" }), row("a@x.fr", "2026-09-01", { vehicleModel: "Clio" })]
    const h = computeHabits(rows, TODAY).habits[0]
    expect(h.serviceId).toBe(1)
    expect(h.vehicleLabel).toBe("de la Clio")
  })

  it("élision devant une voyelle : « de l'Audi », jamais « de la Audi »", () => {
    const label = (vehicleModel: string) => computeHabits([row("a@x.fr", "2026-09-01", { vehicleModel })], TODAY).habits[0].vehicleLabel
    expect(["Audi A3", "Opel Corsa", "Alfa Romeo", "Yaris", "208"].map(label)).toEqual(["de l'Audi A3", "de l'Opel Corsa", "de l'Alfa Romeo", "de la Yaris", "de la 208"])
  })

  it("rythme = écart médian entre visites ; une seule visite = pas de rythme", () => {
    expect(median([30, 60, 30])).toBe(30)
    expect(median([30, 60])).toBe(45)
    const h = computeHabits([row("a@x.fr", "2026-07-01"), row("a@x.fr", "2026-07-31"), row("a@x.fr", "2026-09-29")], TODAY).habits[0]
    expect(h.rhythmDays).toBe(45)
    expect(h.nextDue).toBe("2026-11-13")
    expect(computeHabits([row("b@x.fr", "2026-07-01")], TODAY).habits[0].rhythmDays).toBeNull()
  })

  it("ne compte que les prestations terminées et passées", () => {
    const rows = [row("a@x.fr", "2026-11-01", { status: "cancelled" }), row("a@x.fr", "2026-12-20", { status: "confirmed" })]
    const r = computeHabits(rows, TODAY)
    expect(r.habits).toHaveLength(0)
    expect([...r.upcoming]).toEqual(["a@x.fr"])
  })

  it("sans gabarit connu, impossible de chiffrer : client ignoré", () => {
    expect(computeHabits([row("a@x.fr", "2026-09-01", { vehicleTypeId: null })], TODAY).habits).toHaveLength(0)
  })
})

describe("L152 — destinataires", () => {
  const regular = (email: string, last: string, gap: number) => {
    const d = new Date(`${last}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - gap)
    return [row(email, d.toISOString().slice(0, 10)), row(email, last)]
  }

  it("prochain passage (dernier + rythme) dans les 21 jours ou dépassé : prioritaire, le plus en retard d'abord", () => {
    const rows = [
      ...regular("tard@x.fr", "2026-09-01", 60), // dû le 31/10 : dépassé
      ...regular("bientot@x.fr", "2026-11-10", 40), // dû le 20/12 : dans 13 jours
      ...regular("loin@x.fr", "2026-12-01", 90), // dû en mars : pas prioritaire
    ]
    const r = rankRecipients(computeHabits(rows, TODAY).habits, opts())
    expect(r.map((h) => h.email)).toEqual(["tard@x.fr", "bientot@x.fr"])
  })

  it("client venu une seule fois il y a plus de 30 jours : repli ; trop récent : non", () => {
    const rows = [row("vieux@x.fr", "2026-09-01"), row("recent@x.fr", "2026-11-30")]
    expect(rankRecipients(computeHabits(rows, TODAY).habits, opts()).map((h) => h.email)).toEqual(["vieux@x.fr"])
  })

  it("exclus : rendez-vous à venir, désinscrit, offre reçue depuis 30 jours", () => {
    const rows = [
      ...regular("avenir@x.fr", "2026-09-01", 60),
      row("avenir@x.fr", "2026-12-15", { status: "confirmed" }),
      ...regular("stop@x.fr", "2026-09-01", 60),
      ...regular("offre@x.fr", "2026-09-01", 60),
      ...regular("ok@x.fr", "2026-09-01", 60),
    ]
    const { habits, upcoming } = computeHabits(rows, TODAY)
    const r = rankRecipients(habits, opts({ upcoming, optedOut: new Set(["stop@x.fr"]), recentlyOffered: new Set(["offre@x.fr"]) }))
    expect(r.map((h) => h.email)).toEqual(["ok@x.fr"])
  })

  it("plafond : au plus la limite demandée (2 × créneaux libres)", () => {
    const rows = ["a", "b", "c", "d", "e"].flatMap((p) => regular(`${p}@x.fr`, "2026-09-01", 60))
    expect(rankRecipients(computeHabits(rows, TODAY).habits, opts({ limit: 4 }))).toHaveLength(4)
    expect(rankRecipients(computeHabits(rows, TODAY).habits, opts({ limit: 0 }))).toHaveLength(0)
  })
})
