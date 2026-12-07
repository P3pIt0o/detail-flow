import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L151 — écrans (accueil, réglages, page Flow) et isolation des entreprises (contrôles de source). Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/reglages/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/plan-actions", () => ({}))

import { FlowToday } from "@/components/flow/flow-today"
import { AgentSettingsScreen, type SettingsRowView } from "@/components/flow/agent-settings"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowWeekTiles } from "@/components/flow/flow-week-tiles"
import { buildFlowHome } from "@/lib/flow/home"
import { getFlowPack } from "@/lib/flow/packs"
import { buildWeekDone } from "@/lib/flow/week-done"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { PROSPECTING_SOON } from "@/lib/flow/agent/settings"
import { defaultProfile } from "@/lib/flow/types"

const read = (p: string) => readFileSync(p, "utf8")
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)
const pack = getFlowPack()
const NOW = new Date("2026-12-05T10:00:00Z")

const action = (key: FlowPlanAction["key"]): FlowPlanAction => ({
  key,
  domain: "suggestions",
  allowed: true,
  title: `titre ${key}`,
  why: `pourquoi ${key}`,
  cta: "Ouvrir",
  href: "/admin/factures",
  message: null,
  mapsUrl: null,
})

const row = (over: Partial<SettingsRowView> = {}): SettingsRowView => ({
  key: "reviews",
  label: "Demandes d'avis",
  sentence: "Vos clients reçoivent un e-mail.",
  mode: "ask",
  knobLabel: "Délai",
  knob: 24,
  options: [{ value: 24, label: "24 h" }],
  example: { text: "Bonjour" },
  note: null,
  ...over,
})

describe("L151 — accueil", () => {
  const props = { profile: { stage: "regular", answeredAt: NOW.toISOString() } as never, count: 2, tenant: null, autoOpen: false }

  it("encadré « Cette semaine » : présent avec de vraies actions, absent sinon", () => {
    const view = buildWeekDone({ reviews: 2, followups: 0, emails: 0, rain: 0, posts: 0 }, pack.home.weekDone)
    const withBox = html(createElement(FlowToday, { ...props, next: action("share_work"), weekDone: view }))
    expect(withBox).toContain("Cette semaine, Flow a travaillé pour vous")
    expect(withBox).toContain("2 demandes d&#x27;avis envoyées")
    const without = html(createElement(FlowToday, { ...props, next: action("share_work"), weekDone: buildWeekDone({}, pack.home.weekDone) }))
    expect(without).not.toContain("a travaillé pour vous")
  })

  it("« pourquoi aujourd'hui » et « Pas maintenant »", () => {
    const out = html(createElement(FlowToday, { ...props, next: action("share_work"), whyToday: pack.home.whyNew }))
    expect(out).toContain("Nouveau aujourd&#x27;hui")
    expect(out).toContain("Pas maintenant")
    expect(out).not.toContain("Plus tard")
  })

  it("rien de neuf : « Rien de nouveau aujourd'hui » + la mission, jamais une proposition en tête", () => {
    const out = html(
      createElement(FlowToday, { ...props, next: null, then: [action("share_work")], nothingNew: { line: pack.home.nothingNew, mission: "Contactez 5 garages." } }),
    )
    expect(out).toContain("Rien de nouveau aujourd&#x27;hui")
    expect(out).toContain("Contactez 5 garages.")
    expect(out).not.toContain("Flow vous propose")
    expect(out).not.toContain("Pas maintenant")
    expect(out).toContain("titre share_work")
  })

  it("le tableau de bord applique les règles côté serveur et ne lit jamais l'entreprise du navigateur", () => {
    const page = read("app/admin/(dashboard)/page.tsx")
    for (const s of ["withoutAutomated(", "withoutReviewed(", "pickFront(", "loadWeekDoneCounts(companyId"]) expect(page).toContain(s)
    expect(page).not.toMatch(/searchParams[^;]*companyId/)
  })
})

describe("L151 — réglages « Ce que Flow fait pour moi »", () => {
  const rows = [row(), row({ key: "followups", label: "Relances clients", mode: "auto" }), row({ key: "instagram", label: "Instagram", mode: "off" }), row({ key: "prospecting", label: "Prospection par e-mail", mode: "auto", soon: true })]
  const out = html(createElement(AgentSettingsScreen, { paused: false, rows, services: [], choices: [], sent: [], followups: [] }))

  it("une ligne par automatisation avec sa pastille ; prospection « Bientôt », jamais de message rouge contradictoire", () => {
    for (const label of ["Demandes d&#x27;avis", "Relances clients", "Instagram", "Prospection par e-mail"]) expect(out).toContain(label)
    expect(out).toContain(">Me demande<")
    expect(out).toContain(">Automatique<")
    expect(out).toContain(">Arrêté<")
    expect(out).toContain(">Bientôt<")
    expect(out).toContain("Disponible dès que l&#x27;adresse d&#x27;envoi est prête.")
    expect(out).not.toContain("rien ne part")
    expect(out).not.toContain("text-destructive")
    expect(out.match(/>Bientôt</g)).toHaveLength(1)
  })

  it("la feuille : trois choix radio, un réglage, « Voir le message qui part », « Enregistrer »", () => {
    const src = read("components/flow/agent-settings.tsx")
    expect(src).toContain('type="radio"')
    expect(src).toContain("Voir le message qui part")
    expect(src).toContain("Enregistrer")
    expect(src).toContain("modeLabel[m]")
    expect(pack.home.modeLabel).toEqual({ auto: "Automatique", ask: "Me demande avant", off: "Arrêté" })
    expect(src).not.toContain("Flow s'en occupe")
    expect(src).not.toContain("Désactivé")
  })

  it("la prospection sans adresse d'envoi est refusée côté serveur ; la phrase est unique", () => {
    const src = read("app/admin/(dashboard)/flow/reglages/actions.ts")
    const fn = src.slice(src.indexOf("export async function saveAutomationModeAction"), src.indexOf("export async function saveAutomationKnobAction"))
    expect(fn).toContain('key === "prospecting" && mode === "auto" && !outreachDomain()')
    expect(fn).toContain("PROSPECTING_SOON")
    expect(fn).not.toContain("formData")
    expect(PROSPECTING_SOON).toBe("Disponible dès que l'adresse d'envoi est prête.")
    const page = read("app/admin/(dashboard)/flow/reglages/page.tsx")
    expect(page).toContain('soon: key === "prospecting" && !outreachDomain()')
    expect(page).not.toContain("rien ne part")
  })
})

describe("L151 — page Flow", () => {
  const home = buildFlowHome(
    { canAct: true, plan: [action("review_requests"), action("share_work"), action("pricing_check")], proposal: null, checkinCount: 0, instagram: { connected: false, lastPostAt: null }, now: NOW },
    pack,
  )
  const view = (over = {}) =>
    html(
      createElement(FlowPageView, {
        profile: { ...defaultProfile(), answeredAt: NOW.toISOString() },
        plan: [],
        tenant: null,
        items: home.front ? [home.front] : [],
        ideas: home.later,
        todoTitle: pack.home.page.todo,
        settingsHref: "/admin/flow/reglages",
        ...over,
      }),
    )

  it("UNE action « À faire maintenant », les autres en une ligne sans « ce que vous y gagnez »", () => {
    const out = view()
    expect(out.match(/À faire maintenant/g)).toHaveLength(1)
    expect(out).toContain("Idées de Flow")
    expect(out.match(/Pas maintenant/g)).toHaveLength(1)
    expect(out).not.toContain("Pas maintenant</button></li></ul></div></section><section")
    expect(out).toContain("titre pricing_check")
    expect(out).toContain(">Réglages<")
    // La ligne d'une idée n'a ni phrase d'explication ni bouton de report.
    const ideas = out.slice(out.indexOf("Idées de Flow"))
    expect(ideas).not.toContain(home.front?.gain ?? "§")
    expect(ideas).not.toContain("Pas maintenant")
  })

  it("rien de neuf : « Rien de nouveau aujourd'hui » et la mission", () => {
    const out = view({ items: [], nothingNew: { line: pack.home.nothingNew, mission: "Contactez 5 garages." } })
    expect(out).toContain("Rien de nouveau aujourd&#x27;hui")
    expect(out).toContain("Contactez 5 garages.")
  })

  it("tuiles « Cette semaine » : absentes si tout est à zéro, 3 au plus avec les vraies valeurs", () => {
    expect(html(createElement(FlowWeekTiles, { view: null, title: "Cette semaine" }))).toBe("")
    const v = buildWeekDone({ reviews: 4, followups: 2, emails: 9, rain: 1, posts: 1 }, pack.home.weekDone)
    const out = html(createElement(FlowWeekTiles, { view: v, title: "Cette semaine" }))
    expect(out.match(/<li /g)).toHaveLength(3)
    expect(out).toContain(">4<")
    expect(out).toContain("Avis demandés")
  })

  it("doublons supprimés : plus de bilan, de « Prochaine action de votre plan » ni de digest sur la page", () => {
    const page = read("app/admin/(dashboard)/flow/page.tsx")
    expect(page).not.toContain("FlowResults")
    expect(page).not.toContain("AgentDigest")
    expect(page).toContain("FlowWeekTiles")
    const plan = read("components/flow/week-plan.tsx")
    expect(plan.match(/"Il a répondu"/g)).toHaveLength(1)
    expect(plan).not.toContain('"Réponse"')
    expect(plan).toContain("planTitle(doneCount, visible.length)")
  })

  it("charte : pas d'emoji, pas de mention d'IA, texte ≥ 14 px, un seul bouton bleu plein par écran", () => {
    const files = ["components/flow/flow-week-tiles.tsx", "components/flow/agent-settings.tsx", "components/flow/mission-card.tsx", "components/flow/week-plan.tsx", "lib/flow/week-done.ts"]
    for (const f of files) {
      const src = read(f)
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(src, f).not.toMatch(/\bIA\b|intelligence artificielle|\bGPT\b/)
      expect(src, f).not.toMatch(/text-(xs|\[1[0-3]px\])/)
    }
    // Page Flow : seul « À faire maintenant » porte le bouton bleu plein.
    expect(view().match(/bg-primary text-primary-foreground/g)?.length ?? 0).toBeLessThanOrEqual(1)
    // Réglages : « Enregistrer » est le seul bouton plein de la feuille.
    expect(read("components/flow/agent-settings.tsx").match(/btnPrimary/g)).toHaveLength(2) // import + « Enregistrer »
  })
})

describe("L151 — isolation des entreprises (source)", () => {
  const store = read("lib/flow/home-store.ts")

  it("« Cette semaine » : chaque requête filtre par companyId", () => {
    const fn = store.slice(store.indexOf("export async function loadWeekDoneCounts"), store.indexOf("export async function loadReviewedNames"))
    const queries = fn.match(/count\(sql`[\s\S]*?`\)/g) ?? []
    expect(queries).toHaveLength(5)
    for (const q of queries) expect(q).toContain('"companyId" = ${companyId}')
  })

  it("avis déjà demandés : journal ET réservations filtrés par companyId", () => {
    const fn = store.slice(store.indexOf("export async function loadReviewedNames"))
    expect(fn).toContain("eq(bookings.companyId, companyId)")
    expect(fn).toContain("eq(flowJournal.companyId, companyId)")
  })

  it("mémoire des reports et de la tête : écriture et lecture par l'entreprise de la session, jamais du navigateur", () => {
    const actions = read("app/admin/(dashboard)/flow/actions.ts")
    const fn = actions.slice(actions.indexOf("export async function markFlowShownAction"), actions.indexOf("/** Horaires proposés"))
    expect(fn).toContain("requireCompanyMember()")
    expect(fn).toContain("const companyId = ctx.tenant.id")
    expect(fn).toContain("ctx.isSuperAdmin")
    expect(fn).not.toContain("formData")
    expect(fn).toContain("isProposalType(type)")
    expect(fn).toContain("isFrontEvent(event)")
    const server = read("lib/flow/server.ts")
    expect(server).toContain("getFlowProfile(companyId)")
    expect(server).toContain("onConflictDoUpdate")
    expect(server).toContain("eq(flowProfiles.companyId, companyId)")
  })

  it("le type et l'événement du navigateur sont validés avant d'être enregistrés", async () => {
    const { isFrontEvent, isProposalType } = await import("@/lib/flow/plan")
    expect(["reviews", "prospecting", "instagram"].every(isProposalType)).toBe(true)
    for (const bad of ["", "a b", "../x", "x".repeat(41), 5, null, "Reviews"]) expect(isProposalType(bad)).toBe(false)
    expect(isFrontEvent("due:2")).toBe(true)
    expect(isFrontEvent("")).toBe(true)
    for (const bad of ["x".repeat(61), "a b", "<x>", 3, null]) expect(isFrontEvent(bad)).toBe(false)
  })
})

describe("L151 — idée de type proposition", () => {
  it("la feuille d'une idée « proposition » porte le bouton d'envoi", () => {
    const src = read("components/flow/flow-home.tsx")
    const ideas = src.slice(src.indexOf("export function FlowIdeas"))
    expect(ideas).toContain('item.kind === "proposal"')
    expect(ideas).toContain("answerFlowProposalAction(p.proposalId, true)")
  })
})
