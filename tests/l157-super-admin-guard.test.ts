import { describe, expect, it, vi } from "vitest"

const queries = vi.hoisted(() => ({
  listCompanies: vi.fn(async () => []),
  listBetaLeads: vi.fn(async () => []),
  listPendingSmsRecharges: vi.fn(async () => []),
}))

vi.mock("@/lib/admin", () => ({
  requireSuperAdmin: async () => {
    throw new Error("refusé")
  },
}))
vi.mock("@/lib/super-admin/queries", () => queries)
vi.mock("@/lib/relances/store", () => ({ loadRelanceData: vi.fn(), loadSnapshots: vi.fn() }))
vi.mock("@/components/super-admin/companies-list", () => ({ ClientsList: () => null }))
vi.mock("@/components/super-admin/beta-leads-section", () => ({ BetaLeadsSection: () => null }))
vi.mock("@/components/super-admin/sms-recharges-section", () => ({ SmsRechargesSection: () => null }))
vi.mock("@/components/ui/button", () => ({ buttonVariants: () => "" }))

import SuperAdminDashboard from "@/app/super-admin/page"

describe("L157 super-admin : garde de la page", () => {
  it("accès refusé : aucune lecture des entreprises", async () => {
    await expect(SuperAdminDashboard()).rejects.toThrow("refusé")
    for (const query of Object.values(queries)) expect(query).not.toHaveBeenCalled()
  })
})
