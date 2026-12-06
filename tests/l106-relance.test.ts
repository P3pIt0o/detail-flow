import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L106 — « À relancer » : rythme habituel de chaque véhicule (médiane des écarts
 * entre visites terminées), repli 60 jours, véhicule déjà réservé exclu, et le
 * tenant B ne voit jamais les clients ni les véhicules du tenant A.
 */
vi.mock("server-only", () => ({}))
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))

import {
  buildRebookList,
  findClientRecordId,
  getRebookList,
  newBookingPath,
  medianIntervalDays,
  rebookMessage,
  REBOOK_DEFAULT_DAYS,
  type RebookRow,
  groupRebookRows,
  type RebookEntry,
  countRebookClients,
  getBookingPrefill,
  rebookRhythm,
} from "@/lib/admin/rebook"
import { buildTodayModel, RELAUNCH_AFTER_DAYS, type TodayData, type TodayContext } from "@/lib/admin/today"
import { loadTodayData } from "@/lib/admin/today-query"

const TODAY = "2026-11-28"

const row = (o: Partial<RebookRow>): RebookRow => ({
  clientKey: "a@x.fr",
  vehicleKey: "ab123cd",
  name: "Client A",
  phone: "0611223344",
  email: "a@x.fr",
  vehicle: "Peugeot 208",
  visits: ["2026-09-01"],
  hasUpcoming: false,
  bookingId: 1,
  ...o,
})

describe("L106 — calcul « à relancer » (pur)", () => {
  it("médiane des écarts entre visites distinctes ; null avec une seule visite", () => {
    expect(medianIntervalDays(["2026-01-01"])).toBeNull()
    expect(medianIntervalDays([])).toBeNull()
    // écarts 30, 40, 100 → médiane 40
    expect(medianIntervalDays(["2026-01-01", "2026-01-31", "2026-03-12", "2026-06-20"])).toBe(40)
    // écarts 30 et 50 → 40 ; doublons et désordre tolérés
    expect(medianIntervalDays(["2026-03-22", "2026-01-01", "2026-01-31", "2026-01-31"])).toBe(40)
  })

  it("repli sur les 60 jours déjà en place avec une seule visite", () => {
    expect(REBOOK_DEFAULT_DAYS).toBe(RELAUNCH_AFTER_DAYS)
    expect(REBOOK_DEFAULT_DAYS).toBe(60)
    const due = buildRebookList([row({ visits: ["2026-09-29"] })], TODAY)
    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({ intervalDays: 60, lastVisit: "2026-09-29", dueDate: "2026-11-28" })
    expect(buildRebookList([row({ visits: ["2026-09-30"] })], TODAY)).toEqual([])
  })

  it("avec une seule visite, les 60 jours ne sont pas présentés comme l'habitude du client", () => {
    const [one] = buildRebookList([row({ visits: ["2026-09-01"] })], TODAY)
    expect(one.hasHabit).toBe(false)
    expect(rebookRhythm(one)).toBe("rythme pas encore connu : rappel après 60 jours")
    const [habit] = buildRebookList([row({ visits: ["2026-07-01", "2026-08-01"] })], TODAY)
    expect(habit.hasHabit).toBe(true)
    expect(rebookRhythm(habit)).toBe("tous les 31 jours environ")
    expect(rebookRhythm({ hasHabit: true, intervalDays: 1 })).toBe("chaque jour")
    const page = readFileSync("app/admin/(dashboard)/calendrier/a-relancer/page.tsx", "utf8")
    expect(page).toContain("rebookRhythm(i)")
    expect(page).not.toContain("fréquence habituelle")
  })

  it("rythme habituel : dû quand l'écart médian est atteint", () => {
    const visits = ["2026-08-01", "2026-08-31", "2026-09-30", "2026-10-30"]
    // Dernière visite le 30/10 + 30 jours = 29/11 : pas encore dû le 28/11.
    expect(buildRebookList([row({ visits })], TODAY)).toEqual([])
    expect(buildRebookList([row({ visits })], "2026-11-29")[0]).toMatchObject({ intervalDays: 30, daysLate: 0 })
  })

  it("véhicule avec un rendez-vous à venir exclu ; client réservé sans véhicule précisé aussi", () => {
    expect(buildRebookList([row({ hasUpcoming: true })], TODAY)).toEqual([])
    const rows = [
      row({ vehicleKey: "ab123cd" }),
      row({ vehicleKey: "", vehicle: null, visits: [], hasUpcoming: true, bookingId: 0 }),
    ]
    expect(buildRebookList(rows, TODAY)).toEqual([])
    // Un autre véhicule du même client réservé ne bloque pas celui-ci.
    const other = [row({ vehicleKey: "ab123cd" }), row({ vehicleKey: "zz999zz", hasUpcoming: true })]
    expect(buildRebookList(other, TODAY).map((i) => i.vehicleKey)).toEqual(["ab123cd"])
  })

  it("les plus en retard d'abord ; jamais venu ignoré", () => {
    const list = buildRebookList(
      [
        row({ clientKey: "b", name: "B", visits: ["2026-09-20"] }),
        row({ clientKey: "c", name: "C", visits: ["2026-08-01"] }),
        row({ clientKey: "d", name: "D", visits: [] }),
      ],
      TODAY,
    )
    expect(list.map((i) => i.name)).toEqual(["C", "B"])
  })

  it("message prérempli : vocabulaire véhicule, signé du nom de l'entreprise", () => {
    const m = rebookMessage("Peugeot 208", "Brillance Auto")
    expect(m).toContain("Peugeot 208")
    expect(m).toContain("Brillance Auto")
    expect(m).not.toMatch(/animal|toilett|pelage/i)
    expect(rebookMessage(null, "X")).toContain("votre véhicule")
  })
})

describe("L106 — « Prendre rendez-vous » : écran admin, client présélectionné", () => {
  const records = [
    { id: 5, email: "A@x.fr ", phone: "06 99 99 99 99" },
    { id: 6, email: null, phone: "06 11 22 33 44" },
  ]

  it("même clé que la relance : e-mail, sinon téléphone", () => {
    expect(findClientRecordId("a@x.fr", records)).toBe(5)
    expect(findClientRecordId("0611223344", records)).toBe(6)
    expect(findClientRecordId("inconnu@x.fr", records)).toBeNull()
    expect(findClientRecordId("", records)).toBeNull()
  })

  it("adresse avec ou sans fiche", () => {
    expect(newBookingPath(5)).toBe("/admin/reservations/nouveau?client=5")
    expect(newBookingPath(null)).toBe("/admin/reservations/nouveau")
  })

  it("le client de l'URL n'est retenu que parmi les fiches de l'entreprise", () => {
    const page = readFileSync("app/admin/(dashboard)/reservations/nouveau/page.tsx", "utf8")
    expect(page).toContain("clientRows.find((c) => String(c.id) === pre.client)")
    expect(page).toContain(".where(eq(clients.companyId, companyId))")
    const list = readFileSync("app/admin/(dashboard)/calendrier/a-relancer/page.tsx", "utf8")
    expect(list).toContain(".where(eq(clients.companyId, company.id))")
  })
})

/* ------------------------------------------------------------------------- */
/*  Base PostgreSQL en mémoire : isolation des tenants                        */
/* ------------------------------------------------------------------------- */

let pg: PGlite
const A = 1
const B = 2

const SCHEMA = `
  CREATE TABLE settings ("companyId" int, "businessName" text, "businessPhone" text, "businessAddress" text, "billingProfileConfirmedAt" timestamp);
  CREATE TABLE services (id serial, "companyId" int, visible boolean DEFAULT true);
  CREATE TABLE vehicle_types (id serial, "companyId" int, active boolean DEFAULT true);
  CREATE TABLE business_hours (id serial, "companyId" int, "isOpen" boolean);
  CREATE TABLE public_page_config (id serial, "companyId" int, "publishedAt" timestamp);
  CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text, "customerEmail" text,
    "customerPhone" text, address text, date date, "startTime" text, status text, "totalCents" int DEFAULT 0, "depositCents" int DEFAULT 0, "createdAt" timestamp DEFAULT now());
  CREATE TABLE booking_items (id serial, "bookingId" int, "serviceName" text, "vehicleTypeName" text, "vehicleBrand" text, "vehicleModel" text, "vehiclePlate" text);
  CREATE TABLE invoices (id int PRIMARY KEY, "companyId" int, "bookingId" int, "originalInvoiceId" int, "documentType" text DEFAULT 'invoice',
    status text, "currencyCode" text, "serviceDate" date, "issueDate" date, "createdAt" timestamp DEFAULT now(), "totalCents" int, "balanceCents" int DEFAULT 0);
  CREATE TABLE payments (id serial, "companyId" int, "bookingId" int, status text, "grossAmountCents" int, "refundedAmountCents" int DEFAULT 0, "paidAt" timestamp, "refundedAt" timestamp);
  CREATE TABLE custom_requests (id int PRIMARY KEY, "companyId" int, status text, "createdAt" timestamp DEFAULT now());
`

function seed(c: number) {
  const id = (n: number) => c * 1000 + n
  return `
    INSERT INTO bookings(id, "companyId", "customerName", "customerEmail", "customerPhone", date, "startTime", status) VALUES
      (${id(1)}, ${c}, 'Relance ${c}', 'rel${c}@x.fr', '06 00 00 00 0${c}', '2026-07-01', '09:00', 'completed'),
      (${id(2)}, ${c}, 'Relance ${c}', 'rel${c}@x.fr', '06 00 00 00 0${c}', '2026-08-01', '09:00', 'completed'),
      (${id(3)}, ${c}, 'Demo ${c}', 'demo${c}@x.fr', '1', '2026-01-01', '09:00', 'completed'),
      (${id(4)}, ${c}, 'Revient ${c}', 'rev${c}@x.fr', '1', '2026-06-01', '09:00', 'completed'),
      (${id(5)}, ${c}, 'Revient ${c}', 'rev${c}@x.fr', '1', '2026-12-10', '09:00', 'confirmed'),
      (${id(6)}, ${c}, 'Annule ${c}', 'ann${c}@x.fr', '1', '2026-01-01', '09:00', 'cancelled');
    UPDATE bookings SET "isDemoData" = true WHERE id = ${id(3)};
    INSERT INTO booking_items("bookingId", "serviceName", "vehicleTypeName", "vehicleBrand", "vehicleModel", "vehiclePlate") VALUES
      (${id(1)}, 'Lavage', 'Citadine', 'Marque${c}', 'Modele${c}', 'AA-00${c}-AA'),
      (${id(2)}, 'Lavage', 'Citadine', 'Marque${c}', 'Modele${c}', 'aa 00${c} aa'),
      (${id(3)}, 'Lavage', 'Citadine', 'Demo', 'Demo', NULL),
      (${id(4)}, 'Lavage', 'SUV', 'Rev', 'Rev', NULL),
      (${id(5)}, 'Lavage', 'SUV', 'Rev', 'Rev', NULL),
      (${id(6)}, 'Lavage', 'SUV', 'Ann', 'Ann', NULL);
  `
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(SCHEMA)
  await pg.exec(seed(A))
  await pg.exec(seed(B))
  holder.db = drizzle(pg)
})

describe("L106 — « à relancer » sur une vraie base", () => {
  it("chaque tenant ne voit que ses clients et ses véhicules (plaque normalisée = même véhicule)", async () => {
    for (const [c, other] of [[A, B], [B, A]]) {
      const list = await getRebookList(c, TODAY)
      expect(list.map((i) => i.name)).toEqual([`Relance ${c}`])
      expect(list[0]).toMatchObject({ vehicle: `Marque${c} Modele${c}`, intervalDays: 31, lastVisit: "2026-08-01", bookingId: c * 1000 + 2 })
      const text = JSON.stringify(list)
      expect(text).not.toContain(`Relance ${other}`)
      expect(text).not.toContain(`Marque${other}`)
      expect(text).not.toMatch(/Demo|Revient|Annule/)
    }
  })

  it("entreprise inconnue : rien", async () => {
    expect(await getRebookList(99, TODAY)).toEqual([])
  })

  it("accueil : la carte « À relancer » compte les véhicules du seul tenant", async () => {
    const data = await loadTodayData(A, { timezone: "Europe/Paris", canStats: false, canLeads: false, now: new Date(`${TODAY}T10:00:00Z`) })
    expect(data.rebookCount).toBe(1)
    await pg.exec(`INSERT INTO bookings(id, "companyId", "customerName", "customerEmail", date, "startTime", status)
      VALUES (2900, 2, 'Autre 2', 'autre2@x.fr', '2026-01-01', '09:00', 'completed')`)
    try {
      expect((await loadTodayData(A, { timezone: "Europe/Paris", canStats: false, canLeads: false, now: new Date(`${TODAY}T10:00:00Z`) })).rebookCount).toBe(1)
    } finally {
      await pg.exec(`DELETE FROM bookings WHERE id = 2900`)
    }
    const ctx: TodayContext = {
      href: (p) => p,
      intent: null,
      customSiteKey: null,
      distributionMode: null,
      siteTextComplete: true,
      paymentsEnabled: false,
      shareUrl: "https://x",
    }
    const model = buildTodayModel(data as TodayData, ctx)
    const item = model.todo.find((t) => t.href === "/admin/calendrier/a-relancer")
    expect(item).toMatchObject({ label: "À relancer (1)", detail: "Clients à recontacter", action: "Voir" })
    // La carte remplace la suggestion d'un seul client.
    expect(model.suggestion?.kind).not.toBe("relaunch")
    const empty = await loadTodayData(99, { timezone: "Europe/Paris", canStats: false, canLeads: false, now: new Date(`${TODAY}T10:00:00Z`) })
    expect(buildTodayModel(empty as TodayData, ctx).todo.some((t) => t.href.includes("a-relancer"))).toBe(false)
  })
})

describe("L106 — relecture : visites sans véhicule, rendez-vous non clôturés, clients en ligne", () => {
  const entry = (o: Partial<RebookEntry>): RebookEntry => ({
    bookingId: 1,
    date: "2026-07-01",
    status: "completed",
    name: "Client A",
    phone: "06 11 22 33 44",
    email: "a@x.fr",
    brand: "Renault",
    model: "Clio",
    plate: null,
    ...o,
  })
  const noVehicle = { brand: null, model: null, plate: null }
  const list = (entries: RebookEntry[]) => buildRebookList(groupRebookRows(entries, TODAY), TODAY)

  it("visite récente sans véhicule : aucun véhicule du client n'est relancé", () => {
    expect(list([entry({}), entry({ bookingId: 2, date: "2026-11-21", ...noVehicle })])).toEqual([])
  })

  it("ancienne visite sans véhicule : elle ne forme pas un véhicule à part", () => {
    expect(list([entry({ date: "2026-08-01", ...noVehicle }), entry({ bookingId: 2, date: "2026-11-21" })])).toEqual([])
    expect(list([entry({ date: "2026-06-01", ...noVehicle }), entry({ bookingId: 2 })]).map((i) => i.vehicle)).toEqual(["Renault Clio"])
  })

  it("rendez-vous passé resté confirmé ou en attente d'acompte : l'échéance repart de sa date", () => {
    for (const status of ["confirmed", "pending_deposit"]) {
      expect(list([entry({}), entry({ bookingId: 2, date: "2026-11-21", status })])).toEqual([])
    }
    const old = list([entry({ date: "2026-05-01" }), entry({ bookingId: 2, date: "2026-07-01", status: "confirmed" })])
    expect(old[0]).toMatchObject({ lastVisit: "2026-05-01", dueDate: "2026-08-30" })
  })

  it("ligne sans véhicule : un rendez-vous non clôturé d'un autre véhicule repousse l'échéance", () => {
    const entries = [entry({ date: "2026-05-01", ...noVehicle }), entry({ bookingId: 2, date: "2026-11-21", status: "confirmed" })]
    expect(list(entries)).toEqual([])
  })

  it("quitter « nouveau client » vide l'adresse reprise", () => {
    const form = readFileSync("components/admin/new-booking-form.tsx", "utf8")
    expect(form).toMatch(/address === props\.defaultNewClient\?\.address\) setAddress\(""\)/)
  })

  it("le compte est en clients : deux véhicules d'un même client comptent pour un", () => {
    const two = list([entry({ plate: "AA-111-AA" }), entry({ bookingId: 2, plate: "BB-222-BB" })])
    expect(two).toHaveLength(2)
    expect(countRebookClients(two)).toBe(1)
  })

  it("sans fiche client : « Nouveau RDV » reçoit la réservation à reprendre", () => {
    expect(newBookingPath(null, 12)).toBe("/admin/reservations/nouveau?booking=12")
    expect(newBookingPath(5, 12)).toBe("/admin/reservations/nouveau?client=5")
  })

  it("coordonnées reprises d'une réservation du seul tenant", async () => {
    expect(await getBookingPrefill(A, "1001")).toEqual({
      name: "Relance 1",
      phone: "06 00 00 00 01",
      email: "rel1@x.fr",
      address: "",
    })
    expect(await getBookingPrefill(B, "1001")).toBeNull()
    for (const bad of [undefined, "", "abc", "-1", "99999999999"]) expect(await getBookingPrefill(A, bad)).toBeNull()
  })
})

describe("L106 — même véhicule, même client malgré une saisie incomplète", () => {
  const entry = (o: Partial<RebookEntry>): RebookEntry => ({
    bookingId: 1,
    date: "2026-07-01",
    status: "completed",
    name: "Client A",
    phone: "06 11 22 33 44",
    email: "a@x.fr",
    brand: "Renault",
    model: "Clio",
    plate: null,
    ...o,
  })
  const list = (entries: RebookEntry[]) => buildRebookList(groupRebookRows(entries, TODAY), TODAY)

  it("visite sans plaque puis avec plaque : un seul véhicule", () => {
    expect(list([entry({}), entry({ bookingId: 2, date: "2026-11-21", plate: "AB-123-CD" })])).toEqual([])
  })

  it("rendez-vous à venir sans plaque : le véhicule connu par sa plaque n'est pas relancé", () => {
    expect(list([entry({ plate: "AB-123-CD" }), entry({ bookingId: 2, date: "2026-12-10", status: "confirmed" })])).toEqual([])
  })

  it("deux plaques du même modèle restent deux véhicules", () => {
    expect(list([entry({ plate: "AA-111-AA" }), entry({ bookingId: 2, plate: "BB-222-BB" })])).toHaveLength(2)
  })

  it("téléphone seul (+33 compris) rattaché au client connu par e-mail", () => {
    const later = entry({ bookingId: 2, date: "2026-12-10", status: "confirmed", email: null, phone: "+33 6 11 22 33 44" })
    expect(list([entry({}), later])).toEqual([])
  })

  it("deux e-mails différents ne sont pas fusionnés par un téléphone commun", () => {
    expect(list([entry({}), entry({ bookingId: 2, email: "b@x.fr" })])).toHaveLength(2)
  })

  it("présélection : repli sur le téléphone quand la fiche n'a pas l'e-mail", () => {
    expect(findClientRecordId("a@x.fr", [{ id: 6, email: null, phone: "06 11 22 33 44" }], "+33611223344")).toBe(6)
  })
})
