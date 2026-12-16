import { describe, expect, it } from "vitest"
import { BLOCKER_LABELS, currentBlocker, dueRelance,isExcluded, nextRelance, pillBlocker, relanceState, type Snapshot } from "@/lib/relances/rules"
import { buildRelanceEmail, FIRST_SERVICES_TEXT } from "@/lib/relances/emails"

// Lundi 14 décembre 2026, 10 h à Paris.
const MON = new Date("2026-12-14T09:00:00Z")
const day = (n: number) => new Date(MON.getTime() - n * 86_400_000)

export const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  companyId: 1,
  name: "WaxLab",
  slug: "waxlab",
  status: "BETA",
  customSiteKey: null,
  createdAt: day(30),
  ownerEmail: "pro@garage.fr",
  ownerName: "Marc Dupont",
  ownerVerified: true,
  ownerSuperAdmin: false,
  activated: true,
  serviceCount: 3,
  firstServiceAt: day(29),
  hoursDone: true,
  bookingCount: 2,
  bookingOpen: true,
  lastSeenAt: day(1),
  paused: false,
  unsubscribed: false,
  fillRequested: false,
  visitKnown: true,
  sends: [],
  ...over,
})

describe("L168 blocage", () => {
  it("chaque cas, dans l'ordre, puis levée", () => {
    const nothing = snap({ serviceCount: 0, firstServiceAt: null, hoursDone: false, bookingCount: 0, lastSeenAt: day(20) })
    expect(currentBlocker(nothing, MON)).toBe("services")
    expect(currentBlocker({ ...nothing, serviceCount: 1, firstServiceAt: day(2) }, MON)).toBe("hours")
    expect(currentBlocker({ ...nothing, serviceCount: 1, hoursDone: true }, MON)).toBe("booking")
    expect(currentBlocker(snap({ lastSeenAt: day(14) }), MON)).toBe("absent")
    expect(currentBlocker(snap(), MON)).toBeNull()
  })
  it("pastille : compte non activé d'abord", () => {
    expect(pillBlocker(snap({ activated: false, serviceCount: 0 }), MON)).toBe("activation")
    expect(pillBlocker(snap({ serviceCount: 0, bookingCount: 0 }), MON)).toBe("services")
  })
  it("délais : 1 j après création / prestations, 7 j pour la réservation", () => {
    expect(dueRelance(snap({ serviceCount: 0, bookingCount: 0, createdAt: day(0.5) }), MON)).toBeNull()
    expect(dueRelance(snap({ serviceCount: 0, bookingCount: 0, createdAt: day(1) }), MON)).toEqual({ blocker: "services", rank: 1 })
    expect(dueRelance(snap({ hoursDone: false, firstServiceAt: day(0.5) }), MON)).toBeNull()
    expect(dueRelance(snap({ bookingCount: 0, createdAt: day(6) }), MON)).toBeNull()
    expect(dueRelance(snap({ bookingCount: 0, createdAt: day(7) }), MON)).toEqual({ blocker: "booking", rank: 1 })
  })
  it("1 par semaine, 3 par blocage", () => {
    const s = (sends: Snapshot["sends"]) => dueRelance(snap({ serviceCount: 0, bookingCount: 0, sends }), MON)
    expect(s([{ blocker: "services", rank: 1, dayKey: "2026-12-08" }])).toBeNull()
    expect(s([{ blocker: "services", rank: 1, dayKey: "2026-12-07" }])).toEqual({ blocker: "services", rank: 2 })
    expect(s([1, 2, 3].map((rank) => ({ blocker: "services" as const, rank, dayKey: "2026-11-02" })))).toBeNull()
    // Un autre blocage repart à 1, mais respecte la semaine.
    expect(s([{ blocker: "hours", rank: 3, dayKey: "2026-11-02" }])).toEqual({ blocker: "services", rank: 1 })
  })
  it("exclus : suspendu, archivé, sur mesure, super-admin, non vérifié, domaines de test, pause", () => {
    for (const over of [
      { status: "SUSPENDED" },
      { status: "ARCHIVED" },
      { customSiteKey: "rozan" },
      { ownerSuperAdmin: true },
      { ownerVerified: false },
      { ownerEmail: null },
      { ownerEmail: "a@example.com" },
      { ownerEmail: "a@garage.test" },
      { paused: true },
    ]) {
      const s = snap({ serviceCount: 0, bookingCount: 0, ...over })
      expect(isExcluded(s), JSON.stringify(over)).toBe(true)
      expect(dueRelance(s, MON)).toBeNull()
      expect(nextRelance(s, MON)).toBeNull()
    }
  })
  it("prochaine relance : lundi, mercredi, jeudi, vendredi", () => {
    expect(nextRelance(snap({ serviceCount: 0, bookingCount: 0 }), MON)?.dayKey).toBe("2026-12-14")
    // Après 11 h le lundi : pas le mardi, donc mercredi.
    expect(nextRelance(snap({ serviceCount: 0, bookingCount: 0 }), new Date("2026-12-14T11:00:00Z"))?.dayKey).toBe("2026-12-16")
    expect(
      nextRelance(snap({ serviceCount: 0, bookingCount: 0, sends: [{ blocker: "services", rank: 1, dayKey: "2026-12-11" }] }), MON)?.dayKey,
    ).toBe("2026-12-18")
  })
  it("prochaine relance : délai expiré après 10 h, ce jour-là ne compte pas", () => {
    // Créé dimanche 13/12 à 15 h : pas éligible lundi à 10 h, mardi exclu, donc mercredi.
    const s = snap({ serviceCount: 0, bookingCount: 0, createdAt: new Date("2026-12-13T14:00:00Z") })
    expect(nextRelance(s, new Date("2026-12-14T07:00:00Z"))?.dayKey).toBe("2026-12-16")
  })
})

describe("L168 corrections de revue", () => {
  it("horaires par défaut mais réservations reçues : pas de relance « horaires »", () => {
    expect(currentBlocker(snap({ hoursDone: false }), MON)).toBeNull()
  })
  it("démo gardée à son prix mais réservations reçues : jamais « rentre tes prestations »", () => {
    expect(currentBlocker(snap({ serviceCount: 0, bookingCount: 2 }), MON)).toBeNull()
  })
  it("relance horaires : dit ce que la page propose, sans prétendre qu'on ne peut pas réserver", () => {
    const links = { fillUrl: "", prestationsUrl: "", hoursUrl: "", pageUrl: "", adminUrl: "", unsubscribeUrl: "" }
    const { text } = buildRelanceEmail({ blocker: "hours", rank: 1, firstName: null, links })
    // Aucun horaire affirmé : le pro a pu fermer tous les jours.
    expect(text).toContain("Vérifie tes horaires, ceux de ta page de réservation")
    expect(text).not.toContain("9 h à 18 h")
    expect(text).not.toContain("ne peuvent pas")
    expect(BLOCKER_LABELS.hours).toBe("Horaires à vérifier")
  })
  it("relance horaires, réservation en ligne coupée : ni objet ni texte ne promettent « ta page est prête »", () => {
    const links = { fillUrl: "", prestationsUrl: "", hoursUrl: "", pageUrl: "", adminUrl: "", unsubscribeUrl: "" }
    const m = buildRelanceEmail({ blocker: "hours", rank: 1, firstName: null, links, bookingOpen: false })
    expect(m.subject).not.toContain("prête")
    expect(m.text).not.toContain("prête")
    expect(buildRelanceEmail({ blocker: "hours", rank: 1, firstName: null, links }).subject).toContain("prête")
  })
  it("demande « remplis-les pour moi » : plus aucune relance prestations", () => {
    const s = snap({ serviceCount: 0, bookingCount: 0, fillRequested: true })
    expect(dueRelance(s, MON)).toBeNull()
    expect(nextRelance(s, MON)).toBeNull()
  })
  it("réservation coupée : jamais « ta page est prête »", () => {
    const s = snap({ bookingCount: 0, bookingOpen: false })
    expect(currentBlocker(s, MON)).toBeNull()
    expect(dueRelance(s, MON)).toBeNull()
  })
  it("aucune visite connue : jamais « pas revenu »", () => {
    expect(currentBlocker(snap({ visitKnown: false, lastSeenAt: day(30) }), MON)).toBeNull()
  })
  it("affichage : désinscrit, envoi suspendu, envoi raté", () => {
    const s = snap({ serviceCount: 0, bookingCount: 0 })
    expect(nextRelance({ ...s, unsubscribed: true }, MON)).toBeNull()
    expect(relanceState({ ...s, unsubscribed: true }, MON)).toBe("désinscrit")
    expect(relanceState(s, MON, false)).toBe("envoi suspendu")
    const failed = [{ blocker: "services" as const, rank: 1, dayKey: "2026-12-11", status: "failed" }]
    expect(relanceState({ ...s, sends: failed }, MON)).toBe("relance 1/3 non envoyée")
  })
  it("« Voici ce qui a changé » seulement s'il y a quelque chose à dire", () => {
    const links = { fillUrl: "", prestationsUrl: "", hoursUrl: "", pageUrl: "", adminUrl: "", unsubscribeUrl: "" }
    const mail = (newBookingCount: number) => buildRelanceEmail({ blocker: "absent", rank: 1, firstName: null, links, newBookingCount }).text
    expect(mail(0)).not.toContain("Voici ce qui a changé")
    expect(mail(1)).toContain("Voici ce qui a changé pour toi.")
  })
})

describe("L168 e-mails", () => {
  const links = { fillUrl: "https://x/fill", prestationsUrl: "https://x/p", hoursUrl: "https://x/h", pageUrl: "https://x/r/waxlab", adminUrl: "https://x/a", unsubscribeUrl: "https://x/u" }
  const all = (["services", "hours", "booking", "absent"] as const).flatMap((blocker) =>
    [1, 2, 3].map((rank) => buildRelanceEmail({ blocker, rank, firstName: "Marc", links, newBookingCount: 2, news: ["Cartes cadeaux"] })),
  )
  it("relance 1 « prestations » : texte mot pour mot et deux liens", () => {
    const mail = all[0]
    expect(mail.subject).toBe("Tes prestations, on les remplit pour toi ?")
    expect(mail.text).toContain(FIRST_SERVICES_TEXT)
    expect(mail.text.startsWith("Salut Marc,")).toBe(true)
    for (const s of ["Oui, remplis-les pour moi", "Je les ajoute moi-même", "Clément, fondateur de DetailFlow", "https://x/fill", "https://x/p"]) {
      expect(mail.text).toContain(s)
    }
  })
  it("12 textes différents, sans emoji ni IA, désinscription présente", () => {
    expect(new Set(all.map((m) => m.text)).size).toBe(12)
    for (const m of all) {
      expect(m.text).not.toMatch(/\bIA\b|\p{Extended_Pictographic}/u)
      expect(m.html).toContain("https://x/u")
    }
  })
  it("sans prénom : « Salut, » ; prénom échappé", () => {
    expect(buildRelanceEmail({ blocker: "hours", rank: 1, firstName: null, links }).text.startsWith("Salut,")).toBe(true)
    expect(buildRelanceEmail({ blocker: "hours", rank: 1, firstName: "<b>", links }).html).not.toContain("<b>,")
  })
})
