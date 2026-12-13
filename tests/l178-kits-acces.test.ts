import { beforeEach, describe, expect, it, vi } from "vitest"

/** L178 — accès : la base est simulée, et filtre vraiment sur les colonnes demandées par la requête. */
type Cond = { c?: { name: string }; v?: unknown; and?: Cond[] }
const matches = (row: Record<string, unknown>, cond: Cond): boolean =>
  cond.and ? cond.and.every((x) => matches(row, x)) : row[cond.c!.name] === cond.v

const state = vi.hoisted(() => ({
  user: null as null | { id: string; name: string; email: string },
  ctx: null as null | { user: { id: string }; role: string; tenant: Record<string, unknown> },
  rows: new Map<string, Record<string, unknown>[]>(),
  rendered: [] as unknown[],
}))

vi.mock("drizzle-orm", async (original) => ({
  ...(await original<typeof import("drizzle-orm")>()),
  eq: (c: unknown, v: unknown) => ({ c, v }),
  and: (...and: unknown[]) => ({ and }),
}))
vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm")
  return {
    db: {
      select: () => ({
        from: (table: never) => ({
          where: (cond: Cond) => {
            const found = (state.rows.get(getTableName(table)) ?? []).filter((r) => matches(r, cond))
            return Object.assign(Promise.resolve(found), { limit: async () => found, orderBy: async () => found })
          },
        }),
      }),
    },
  }
})
vi.mock("@/lib/booking/queries", () => ({
  getVehicleTypes: async (cid: number) => (state.rows.get("vehicle_types") ?? []).filter((r) => r.companyId === cid),
  getServicePrices: async (cid: number) => (state.rows.get("service_prices") ?? []).filter((r) => r.companyId === cid),
}))
vi.mock("@/lib/formation/session", () => ({ getFormationUser: async () => state.user }))
vi.mock("@/lib/admin", () => ({ getCompanyMemberContext: async () => state.ctx }))
vi.mock("@/lib/invoice/logo", () => ({ getLogoDataUrl: async () => null }))
vi.mock("@/lib/formation/kits/pdf", () => ({
  renderKitPdf: async (_kit: unknown, profile: unknown) => {
    state.rendered.push(profile)
    return Buffer.from("%PDF-test")
  },
}))

import { GET } from "@/app/api/formation/kits/[id]/pdf/route"
import { renderText, type KitProfile } from "@/lib/formation/kits/content"

const call = (id: string, query = "") =>
  GET(new Request(`https://detailflow.fr/api/formation/kits/${id}/pdf${query}`), { params: Promise.resolve({ id }) })
const lastProfile = () => JSON.stringify(state.rendered.at(-1))
const tenant = (id: number, name: string) => ({ id, name, logoUrl: null, currency: "EUR", country: "FR", address: null, city: null, postalCode: null, phone: null, email: null })

beforeEach(() => {
  state.rendered.length = 0
  state.user = { id: "a", name: "Alice Aubert", email: "alice@a.test" }
  state.ctx = { user: { id: "a" }, role: "OWNER", tenant: tenant(1, "Entreprise A") }
  state.rows = new Map([
    ["company_members", [{ id: 1, userId: "a", companyId: 1 }, { id: 2, userId: "b", companyId: 2 }]],
    ["settings", [{ companyId: 2, legalRegistrationNumber: "222222222" }, { companyId: 1, legalRegistrationNumber: "111111111" }]],
    ["services", [{ id: 2, companyId: 2, visible: true, name: "Formule B", basePriceCents: 999 }, { id: 1, companyId: 1, visible: true, name: "Formule A", basePriceCents: 5000 }, { id: 3, companyId: 1, visible: false, name: "Cachée", basePriceCents: 1 }]],
    ["tenantSeoSettings", [{ companyId: 2, googleBusinessUrl: "https://g.page/b" }]],
    ["formation_answers", [{ userId: "b", key: "formules", value: [{ nom: "Réponse B", contenu: "", prixCents: 1, dureeMin: 60 }] }]],
  ])
})

describe("L178 — route des kits", () => {
  it("vierge sans session : public, sans aucune donnée", async () => {
    state.user = null
    const res = await call("facture", "?v=vierge")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/pdf")
    expect(res.headers.get("cache-control")).toContain("public")
    expect(state.rendered).toEqual([null])
  })
  it("à mon nom sans session : 401 ; kit inconnu : 404", async () => {
    state.user = null
    expect((await call("facture")).status).toBe(401)
    expect((await call("inconnu", "?v=vierge")).status).toBe(404)
    expect(state.rendered).toEqual([])
  })
  it("à mon nom : données de son entreprise seulement, jamais en cache partagé", async () => {
    const res = await call("facture")
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    const p = lastProfile()
    for (const ok of ["Entreprise A", "111111111", "Formule A", "Alice"]) expect(p).toContain(ok)
    for (const ko of ["222222222", "Formule B", "Réponse B", "g.page/b", "Cachée"]) expect(p).not.toContain(ko)
  })
  it("l'utilisateur B n'obtient rien de A, même avec le contexte d'entreprise de A", async () => {
    state.user = { id: "b", name: "Bruno", email: "bruno@b.test" }
    await call("facture") // contexte resté sur l'entreprise A (hôte de A)
    const p = lastProfile()
    for (const ko of ["Entreprise A", "111111111", "Formule A", "alice"]) expect(p).not.toContain(ko)
    expect(p).toContain("Réponse B")
  })
  it("non-membre (super-admin en assistance) et EMPLOYEE : aucune donnée d'entreprise", async () => {
    state.rows.set("company_members", [])
    await call("facture")
    expect(lastProfile()).not.toContain("111111111")
    state.rows.set("company_members", [{ id: 1, userId: "a", companyId: 1 }])
    state.ctx = { ...state.ctx!, role: "EMPLOYEE" }
    await call("facture")
    expect(lastProfile()).not.toContain("111111111")
    expect(lastProfile()).not.toContain("Entreprise A")
  })
})

describe("L178 — champs du document", () => {
  const profile = () => state.rendered.at(-1) as KitProfile
  const answersOfA = [{ userId: "a", key: "formules", value: [{ nom: "Ancienne formule", contenu: "", prixCents: 1000, dureeMin: 60 }] }]

  it("les prestations visibles priment sur les réponses de formation", async () => {
    state.rows.set("formation_answers", answersOfA)
    await call("grille-prix")
    expect(profile().formules.map((f) => f.nom)).toEqual(["Formule A"])
    state.rows.set("services", [])
    await call("grille-prix")
    expect(profile().formules.map((f) => f.nom)).toEqual(["Ancienne formule"])
  })
  it("tarifs différents par véhicule : « à partir de » le plus bas", async () => {
    state.rows.set("vehicle_types", [{ id: 10, companyId: 1 }, { id: 11, companyId: 1 }])
    state.rows.set("service_prices", [{ companyId: 1, serviceId: 1, vehicleTypeId: 11, priceCents: 7000 }])
    await call("grille-prix")
    expect(profile().formules[0].prix).toMatch(/^à partir de 50/)
    state.rows.set("service_prices", [10, 11].map((v) => ({ companyId: 1, serviceId: 1, vehicleTypeId: v, priceCents: 7000 })))
    await call("grille-prix")
    expect(profile().formules[0].prix).toMatch(/^70/)
  })
  it("devise de l'entreprise, y compris pour les réponses de formation", async () => {
    state.ctx!.tenant.currency = "CHF"
    state.rows.set("services", [])
    state.rows.set("formation_answers", answersOfA)
    await call("grille-prix")
    expect(profile().formules[0].prix).toContain("CHF")
  })
  it("un SIRET est ramené au SIREN ; un prénom seul s'imprime, suivi du nom à écrire", async () => {
    state.user = { id: "a", name: "Alice", email: "alice@a.test" }
    state.rows.set("settings", [{ companyId: 1, invoiceSiret: "111 111 111 00012" }])
    await call("facture")
    expect(profile().fields.siren).toBe("111111111")
    expect(profile().fields.prenom).toBe("Alice")
    expect(renderText("Signature de {{nom}}. [Prénom Nom]", profile())).toBe("Signature de Alice ______________. Alice ______________")
  })
  it("le vendeur est le propriétaire, jamais un ADMIN salarié", async () => {
    await call("facture")
    expect(profile().fields.proprietaire).toBe("Alice Aubert")
    state.ctx = { ...state.ctx!, role: "ADMIN" }
    await call("facture")
    expect(profile().fields.proprietaire).toBeUndefined()
  })
})
