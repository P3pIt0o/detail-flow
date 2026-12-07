import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L106 — retrouver un client plus vite : sans accents, téléphone comparé par
 * chiffres (+33 compris), véhicule et plaque. Le tenant B ne voit jamais les
 * véhicules du tenant A.
 */
vi.mock("server-only", () => ({}))
vi.mock("@/lib/admin/admin-company", () => ({ requireAdminCompanyId: async () => 0 }))
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))

import { clientMatchesQuery } from "@/lib/admin/client-crm"
import { getMergedClients } from "@/lib/admin/queries"

const client = {
  name: "Hélène Dupré",
  email: "helene@exemple.fr",
  phone: "+33 6 12 34 56 78",
  vehicles: ["Renault Clio AB-123-CD"],
}

describe("L106 — recherche client (pure)", () => {
  it("sans accents ni majuscules", () => {
    expect(clientMatchesQuery(client, "helene")).toBe(true)
    expect(clientMatchesQuery(client, "DUPRE")).toBe(true)
    expect(clientMatchesQuery(client, "Hélène")).toBe(true)
    expect(clientMatchesQuery(client, "martin")).toBe(false)
  })

  it("téléphone : chiffres seuls, 06 et +33 équivalents", () => {
    expect(clientMatchesQuery(client, "06 12 34")).toBe(true)
    expect(clientMatchesQuery(client, "0612345678")).toBe(true)
    expect(clientMatchesQuery(client, "+33612")).toBe(true)
    expect(clientMatchesQuery({ ...client, phone: "06.12.34.56.78" }, "+33 6 12 34 56 78")).toBe(true)
    expect(clientMatchesQuery(client, "0799")).toBe(false)
  })

  it("véhicule et plaque (tirets et espaces ignorés)", () => {
    expect(clientMatchesQuery(client, "clio")).toBe(true)
    expect(clientMatchesQuery(client, "ab123cd")).toBe(true)
    expect(clientMatchesQuery(client, "AB 123")).toBe(true)
    expect(clientMatchesQuery({ ...client, vehicles: [] }, "clio")).toBe(false)
  })

  it("recherche vide : tout le monde", () => {
    expect(clientMatchesQuery(client, "   ")).toBe(true)
  })
})

let pg: PGlite

const SCHEMA = `
  CREATE TABLE clients (id serial PRIMARY KEY, "companyId" int, name text, email text, phone text, address text, notes text,
    "customerType" text, country text, "legalRegistrationNumber" text, "legalRegistrationScheme" text, "vatNumber" text,
    "createdAt" timestamp DEFAULT now(), "updatedAt" timestamp DEFAULT now());
  CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text, "customerEmail" text,
    "customerPhone" text, date date, status text, "totalCents" int DEFAULT 0);
  CREATE TABLE booking_items (id serial, "bookingId" int, "vehicleBrand" text, "vehicleModel" text, "vehiclePlate" text);
`

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(SCHEMA)
  for (const c of [1, 2]) {
    await pg.exec(`
      INSERT INTO bookings(id, "companyId", "customerName", "customerEmail", "customerPhone", date, status) VALUES
        (${c * 10 + 1}, ${c}, 'Commun', 'commun@x.fr', '0600000000', '2026-10-01', 'completed');
      INSERT INTO booking_items("bookingId", "vehicleBrand", "vehicleModel", "vehiclePlate") VALUES
        (${c * 10 + 1}, 'Marque${c}', 'Modele${c}', 'PL-00${c}-AQ');
    `)
  }
  holder.db = drizzle(pg)
})

describe("L106 — véhicules des clients sur une vraie base", () => {
  it("même client (même e-mail) dans deux tenants : chacun ne voit que ses véhicules", async () => {
    for (const [c, other] of [[1, 2], [2, 1]]) {
      const list = await getMergedClients(c)
      expect(list).toHaveLength(1)
      expect(list[0].vehicles.join(" ")).toContain(`Marque${c} Modele${c}`)
      expect(list[0].vehicles.join(" ")).toContain(`PL-00${c}-AQ`)
      expect(JSON.stringify(list)).not.toContain(`Marque${other}`)
      expect(clientMatchesQuery(list[0], `pl00${c}`)).toBe(true)
      expect(clientMatchesQuery(list[0], `pl00${other}`)).toBe(false)
    }
  })

  it("plaque absente (migration non appliquée) : la liste reste lisible", async () => {
    await pg.exec(`ALTER TABLE booking_items DROP COLUMN "vehiclePlate"`)
    const list = await getMergedClients(1)
    expect(list[0].vehicles.join(" ")).toContain("Marque1 Modele1")
  })
})

describe("L106 — plusieurs clients dans la même entreprise", () => {
  it("chaque fiche n'a que ses véhicules, avec ou sans e-mail", async () => {
    await pg.exec(`
      INSERT INTO bookings(id, "companyId", "customerName", "customerEmail", "customerPhone", date, status) VALUES
        (301, 3, 'Alice', 'alice@x.fr', '0611111111', '2026-10-01', 'completed'),
        (302, 3, 'Bruno', 'bruno@x.fr', '0622222222', '2026-10-02', 'completed'),
        (303, 3, 'Chloe', NULL, '0633333333', '2026-10-03', 'completed'),
        (304, 3, 'David', '', '0644444444', '2026-10-04', 'completed');
      INSERT INTO clients("companyId", name, phone) VALUES (3, 'Chloe', '06 33 33 33 33'), (3, 'David', '06 44 44 44 44');
      INSERT INTO booking_items("bookingId", "vehicleBrand", "vehicleModel") VALUES
        (301, 'VA', 'A'), (302, 'VB', 'B'), (303, 'VC', 'C'), (304, 'VD', 'D');
    `)
    const list = await getMergedClients(3)
    const of = (name: string) => list.find((c) => c.name === name)!.vehicles
    expect(of("Alice")).toEqual(["VA A"])
    expect(of("Bruno")).toEqual(["VB B"])
    expect(of("Chloe")).toEqual(["VC C"])
    expect(of("David")).toEqual(["VD D"])
  })
})
