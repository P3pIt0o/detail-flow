import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

const A = 11
const B = 22
const mocks = vi.hoisted(() => ({
  companyId: 11,
  allowed: false,
  owners: [11] as number[],
  writes: vi.fn(),
}))

vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => mocks.allowed }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({
    tenant: { id: mocks.companyId, slug: "autocare", timezone: "Europe/Paris", status: "active" },
    user: { id: "u1" },
    role: "OWNER",
  }),
}))
// La base filtre réellement sur le companyId passé dans la requête.
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (cond: never) => ({
          limit: async () => {
            const { sql, params } = new PgDialect().sqlToQuery(cond)
            expect(sql).toContain('"companyId"')
            return mocks.owners.includes(params[0] as number) ? [{ id: 1 }] : []
          },
        }),
      }),
    }),
  },
}))
vi.mock("@/lib/leads/server", () => {
  const lead = {
    id: 1,
    contactName: "Camille Martin",
    status: "NEW",
    source: "MANUAL",
    phone: "06 12 34 56 78",
    email: "camille@example.test",
    nextFollowUpAt: new Date("2026-12-14T00:00:00Z"),
    lastActivityAt: new Date("2026-12-10T00:00:00Z"),
  }
  return {
    isLeadsSchemaNotReady: () => false,
    isMissingRelationError: () => false,
    getLeadKpis: async () => ({ newCount: 1, toFollowUp: 0, appointment: 0, client: 0 }),
    listLeads: async () => ({ items: [lead], total: 1, page: 1, pageSize: 25, totalPages: 1 }),
    getLeadDetail: async () => ({ lead, activities: [] }),
    addLeadNote: mocks.writes,
    changeLeadStatusManual: mocks.writes,
    createManualLead: mocks.writes,
    deleteLead: mocks.writes,
    findDuplicateLead: mocks.writes,
    setLeadFollowUp: mocks.writes,
    updateLeadFields: mocks.writes,
  }
})
vi.mock("@/lib/admin/public-link", () => ({ resolvePublicLink: () => ({ url: "https://resa.test" }) }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
// Déclaration de fonction : disponible dans les vi.mock, remontés en tête de fichier.
function stub(name: string) {
  return () => createElement("span", null, `[${name}]`)
}
vi.mock("@/components/admin/leads/new-lead-dialog", () => ({ NewLeadDialog: stub("nouveau") }))
vi.mock("@/components/admin/leads/leads-filters", () => ({ LeadsFilters: stub("filtres") }))
vi.mock("@/components/admin/leads/lead-status-controls", () => ({ LeadStatusControls: stub("statut") }))
vi.mock("@/components/admin/leads/lead-follow-up-controls", () => ({ LeadFollowUpControls: stub("relance") }))
vi.mock("@/components/admin/leads/lead-note-form", () => ({ LeadNoteForm: stub("note") }))
vi.mock("@/components/admin/leads/lead-delete-button", () => ({ LeadDeleteButton: stub("supprimer") }))

import { getLeadsAccess } from "@/lib/leads/access"
import LeadsPage from "@/app/admin/(dashboard)/leads/page"
import LeadDetailPage from "@/app/admin/(dashboard)/leads/[id]/page"
import {
  addLeadNoteAction,
  changeLeadStatusAction,
  createLeadAction,
  deleteLeadAction,
  setLeadFollowUpAction,
  updateLeadAction,
} from "@/app/admin/(dashboard)/leads/actions"

const list = async () => renderToStaticMarkup(await LeadsPage({ searchParams: Promise.resolve({}) }))
const detail = async () =>
  renderToStaticMarkup(await LeadDetailPage({ params: Promise.resolve({ id: "1" }), searchParams: Promise.resolve({}) }))
const WRITE_STUBS = ["[nouveau]", "[statut]", "[relance]", "[note]", "[supprimer]", "Copier le lien"]

beforeEach(() => {
  mocks.companyId = A
  mocks.allowed = false
  mocks.owners = [A]
  mocks.writes.mockClear()
})

describe("L89 — prospects après retour à Essentiel", () => {
  it("full / read_only / locked", async () => {
    expect(await getLeadsAccess(A)).toBe("read_only")
    mocks.allowed = true
    expect(await getLeadsAccess(A)).toBe("full")
    mocks.allowed = false
    mocks.owners = []
    expect(await getLeadsAccess(A)).toBe("locked")
  })

  it("les prospects du tenant B ne rendent pas A consultable", async () => {
    mocks.owners = [B]
    expect(await getLeadsAccess(A)).toBe("locked")
    expect(await list()).not.toContain("Camille Martin")
    await expect(detail()).rejects.toThrow("NOT_FOUND")
  })

  it("lecture seule : liste et fiche consultables, contacts directs, aucun bouton d'écriture", async () => {
    const pages = [await list(), await detail()]
    for (const html of pages) {
      expect(html).toContain("Camille Martin")
      expect(html).toContain("restent consultables")
      for (const stubbed of WRITE_STUBS) expect(html).not.toContain(stubbed)
    }
    expect(pages[1]).toContain("tel:0612345678")
    expect(pages[1]).toContain("mailto:camille@example.test")
    expect(pages[1]).toContain("wa.me/")
    expect(pages[1]).toContain("14 décembre 2026")
  })

  it("lien vers l'abonnement : bouton bordé sur la liste, rien sur la fiche (aperçu validé)", async () => {
    expect(await list()).toMatch(/<a[^>]*class="[^"]*\bborder\b[^"]*"[^>]*>Voir mon abonnement<\/a>/)
    expect(await detail()).not.toContain("Voir mon abonnement")
  })

  it("droit présent : écriture inchangée", async () => {
    mocks.allowed = true
    expect(await list()).toContain("[nouveau]")
    const html = await detail()
    for (const stubbed of WRITE_STUBS.slice(1)) expect(html).toContain(stubbed)
    expect(html).not.toContain("restent consultables")
  })

  it("les actions restent refusées en lecture seule", async () => {
    const fd = new FormData()
    for (const action of [
      createLeadAction,
      updateLeadAction,
      changeLeadStatusAction,
      addLeadNoteAction,
      setLeadFollowUpAction,
      deleteLeadAction,
    ]) {
      await expect(action(fd)).rejects.toThrow("FEATURE_LOCKED")
    }
    expect(mocks.writes).not.toHaveBeenCalled()
  })
})
