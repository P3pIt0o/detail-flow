import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L146 — nouvelle interface de Flow : accueil « une chose à la fois » et liste claire. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(""),
}))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))

import { FlowPlan } from "@/components/flow/flow-plan"
import { FlowToday } from "@/components/flow/flow-today"
import { FlowBadge, flowMeta } from "@/components/flow/flow-ui"
import { CopyLinkRound } from "@/components/admin/today/copy-link-round"
import { buildWeekPlan, type FlowContext } from "@/lib/flow/plan"
import { getFlowPack } from "@/lib/flow/packs"
import { defaultProfile } from "@/lib/flow/types"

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
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

describe("L146 — accueil (écran A)", () => {
  const out = html(createElement(FlowToday, { profile: answered, next: plan[0], count: plan.length, then: plan.slice(1, 4), tenant: null, autoOpen: false }))

  it("une seule proposition en avant, compteur, « Plus tard », « Ensuite »", () => {
    expect(out).toContain("Flow vous propose")
    expect(out).toContain(`1 sur ${plan.length}`)
    expect(out).toContain("Plus tard")
    expect(out).toContain("Ensuite")
    expect(out).toContain(plan[0].title)
    for (const a of plan.slice(1, 4)) expect(out).toContain(a.title)
    expect(count(out, /<h2/g)).toBe(1)
  })

  it("un seul bouton bleu plein, pas de boule, pas d'emoji", () => {
    expect(count(out, /bg-primary text-primary-foreground/g)).toBeLessThanOrEqual(1)
    expect(out).not.toContain("flow-orb")
    expect(out).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(html(createElement(FlowBadge))).not.toContain("flow-orb")
  })

  it("sans « then », l'accueil reste valide (pas de liste « Ensuite »)", () => {
    const alone = html(createElement(FlowToday, { profile: answered, next: plan[0], count: plan.length, tenant: null, autoOpen: false }))
    expect(alone).not.toContain("Ensuite")
  })

  it("« Ensuite » ne dépasse pas 3 lignes et le compteur reste cohérent", () => {
    expect(count(out, /<li>/g)).toBeLessThanOrEqual(3)
  })

  it("bouton lien rond : libellé accessible, 44 px", () => {
    const b = html(createElement(CopyLinkRound, { url: "/reserver" }))
    expect(b).toContain('aria-label="Copier mon lien"')
    expect(b).toContain("size-11")
  })
})

describe("L146 — liste des propositions (écran B)", () => {
  const out = html(createElement(FlowPlan, { actions: plan, tenant: null, onAuthorize: () => {} }))

  it("une carte par proposition, avec icône horloge accessible", () => {
    expect(count(out, /<li /g)).toBe(plan.length)
    const full = plan.filter((a) => a.key !== "pricing_check").length
    expect(count(out, /aria-label="Me le reproposer demain"/g)).toBe(full)
    expect(out).toContain("Faite")
    expect(out).toContain("Pas pour moi")
  })

  it("un seul bouton bleu plein dans toute la liste", () => {
    expect(count(out, /bg-primary text-primary-foreground/g)).toBeLessThanOrEqual(1)
  })

  it("« Mes prix » : une ligne compacte, sans « Faite » ni horloge", () => {
    const price = plan.find((a) => a.key === "pricing_check") ?? {
      ...plan[0],
      key: "pricing_check" as const,
      title: "Mes prix",
      cta: "Vérifier",
    }
    const row = html(createElement(FlowPlan, { actions: [plan[0], price], tenant: null, onAuthorize: () => {} }))
    const li = row.split("<li ")[2] ?? ""
    expect(li).toContain(price.title)
    expect(li).not.toContain("Faite")
    expect(li).not.toContain("Me le reproposer demain")
  })

  it("boutons de 44 px minimum, pas de boule, une catégorie par carte", () => {
    expect(out).not.toContain("flow-orb")
    expect(out).not.toContain("min-h-10 ")
    for (const a of plan) expect(out).toContain(flowMeta(a.key).category)
  })

  it("clé inconnue : icône et catégorie par défaut", () => {
    expect(flowMeta("inconnue").category).toBe("Flow")
  })
})
