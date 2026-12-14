import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/admin", () => ({ requireSuperAdmin: async () => ({ id: "u1" }) }))
vi.mock("@/lib/flow/social/config", async (original) => ({
  ...(await original<object>()),
  isSocialPublishingConfigured: () => true,
}))
vi.mock("@/lib/platform-social/store", () => ({
  listAccounts: async () => ({ available: true, accounts: [] }),
  listPosts: async () => [],
}))
vi.mock("@/components/super-admin/social-planner", () => ({ SocialPlanner: () => null }))

import Page from "@/app/super-admin/reseaux/page"

const label = async (semaine: string) =>
  (await Page({ searchParams: Promise.resolve({ semaine }) })).props.data.week.label

describe("L182 — titre de la semaine", () => {
  it("écrit le mois une seule fois quand la semaine tient dans un mois", async () => {
    expect(await label("2026-12-16")).toBe("Semaine du 14 au 20 décembre")
  })
  it("écrit « 1er »", async () => {
    expect(await label("2027-02-03")).toBe("Semaine du 1er au 7 février")
  })
  it("écrit « 1er » aussi pour le dimanche", async () => {
    expect(await label("2027-07-28")).toBe("Semaine du 26 juillet au 1er août")
  })
  it("garde les deux mois à cheval", async () => {
    expect(await label("2026-12-30")).toBe("Semaine du 28 décembre au 3 janvier")
  })
})
