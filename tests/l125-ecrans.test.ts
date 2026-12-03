import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L125 — rendu des écrans de Flow (sans base, sans navigateur). */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => "/admin/parametres",
  useSearchParams: () => new URLSearchParams("tab=hours"),
}))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))

import { FlowPlan } from "@/components/flow/flow-plan"
import { FlowToday } from "@/components/flow/flow-today"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowHelp } from "@/components/flow/flow-help"
import { LeadCard } from "@/components/admin/leads/lead-card"
import { buildWeekPlan, type FlowContext } from "@/lib/flow/plan"
import { getFlowPack } from "@/lib/flow/packs"
import { defaultPermissions, defaultProfile } from "@/lib/flow/types"

const NOW = new Date("2026-11-29T10:00:00Z")
const ctx: FlowContext = {
  businessName: "Éclat Auto",
  city: "Lyon",
  openDayCount: 5,
  serviceCount: 3,
  recentClients: ["Marc D."],
  hasPastClients: true,
  emptyDay: { date: "2026-12-01", label: "Mardi" },
  unpaidCount: 0,
  paymentsReady: true,
}
const answered = { ...defaultProfile(), stage: "regular" as const, answeredAt: NOW.toISOString() }
const plan = buildWeekPlan(answered, ctx, getFlowPack(), NOW)
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el)

describe("L125 — écrans Flow", () => {
  it("plan : boutons Faite / Me le reproposer demain / Pas pour moi ; « Autoriser Flow » si le domaine est refusé", () => {
    const out = html(createElement(FlowPlan, { actions: plan, tenant: null, onAuthorize: () => {} }))
    expect(out).toContain("Faite")
    expect(out).toContain("Me le reproposer demain")
    expect(out).toContain("Pas pour moi")
    expect(plan.find((a) => a.key === "empty_day")?.allowed).toBe(false)
    expect(out).toContain("Autoriser Flow à préparer le message")
    expect(plan.length).toBeGreaterThanOrEqual(3)
  })

  it("Aujourd'hui : sans réponses → « Commencer (4 questions) » ; sinon prochaine action + « Voir tout »", () => {
    const empty = html(createElement(FlowToday, { profile: null, next: plan[0], count: plan.length, tenant: null, autoOpen: false }))
    expect(empty).toContain("Commencer (4 questions)")
    const full = html(createElement(FlowToday, { profile: answered, next: plan[0], count: plan.length, tenant: "eclat", autoOpen: false }))
    expect(full).toContain(plan[0].title)
    expect(full).toContain(`Voir tout (${plan.length})`)
    expect(full).toContain("/admin/flow?tenant=eclat")
  })

  it("page Flow : réglages (réponses, autorisations, aide spontanée activée)", () => {
    const out = html(createElement(FlowPageView, { profile: answered, plan, tenant: null }))
    expect(out).toContain("Cette semaine")
    expect(out).toContain("Mes réponses au questionnaire")
    expect(out).toContain("Ce que Flow a le droit de faire")
    expect(out).toContain("Flow propose son aide de lui-même")
    expect(out).toContain('aria-checked="true"')
    const off = html(createElement(FlowPageView, { profile: { ...answered, helpEnabled: false }, plan, tenant: null }))
    expect(off).toContain("Désactivée")
  })

  it("aide « ? » : bouton accessible, nommé d'après l'écran", () => {
    const out = html(
      createElement(FlowHelp, { spontaneous: true, companyName: "Éclat Auto", support: { email: "", whatsapp: "" } }),
    )
    expect(out).toContain('aria-label="Aide de Flow : Horaires"')
    expect(out).toContain("size-12")
  })

  it("prospect : badge « Pro » uniquement pour un prospect pro", () => {
    const base = {
      id: 1,
      href: "/admin/leads/1",
      contactName: "Garage du Parc",
      status: "NEW" as const,
      source: "FLOW" as const,
      phone: null,
      email: null,
      vehicle: null,
      serviceInterest: null,
      followUpBucket: "none" as const,
      lastActivityLabel: "aujourd'hui",
    }
    const pro = html(createElement(LeadCard, { lead: { ...base, kind: "pro" } }))
    expect(pro).toContain(">Pro<")
    expect(pro).toContain(">Flow<")
    expect(html(createElement(LeadCard, { lead: base }))).not.toContain(">Pro<")
    expect(html(createElement(LeadCard, { lead: { ...base, kind: "particulier" } }))).not.toContain(">Pro<")
  })

  it("autorisations par défaut reprises dans le plan (prospection oui, relances non)", () => {
    expect(defaultPermissions().prospecting).toBe(true)
    expect(plan.find((a) => a.domain === "followups")?.message ?? null).toBeNull()
  })
})
