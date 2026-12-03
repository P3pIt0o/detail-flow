import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L136 — Flow expliqué : règles pures et rendu (sans base, sans navigateur). */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({}))

import { firstNameOf } from "@/lib/admin/person-name"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { summarizeNames } from "@/lib/flow/client-names"
import { buildFlowHome, homeSnoozeKey, isHomeSnoozeTarget, shouldShowIntro, singleSearchEntry, type FlowHomeInput } from "@/lib/flow/home"
import { FLOW_ACTION_KEYS, getFlowPack as getCallsPack } from "@/lib/flow/pack"
import { getFlowPack } from "@/lib/flow/packs"
import { buildWeekPlan, type FlowContext, type FlowPlanAction } from "@/lib/flow/plan"
import { contextFromRaw } from "@/lib/flow/query"
import { defaultPermissions, defaultProfile } from "@/lib/flow/types"
import { AutomationSettings } from "@/components/flow/automation-settings"
import { FlowCallSettings } from "@/components/flow/call-settings"
import { FlowHomeActions } from "@/components/flow/flow-home"
import { FlowIntro, FlowOffer } from "@/components/flow/flow-intro"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowPlan } from "@/components/flow/flow-plan"

const pack = getFlowPack()
const NOW = new Date("2026-12-01T10:00:00Z")
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el).replace(/&#x27;/g, "'")

const ctx = (over: Partial<FlowContext> = {}): FlowContext => ({
  businessName: "Éclat Auto",
  city: "Lyon",
  openDayCount: 5,
  serviceCount: 3,
  recentClients: ["Julie B.", "Paul D.", "Léa R."],
  hasPastClients: true,
  emptyDay: { date: "2026-12-03", label: "Jeudi" },
  unpaidCount: 0,
  paymentsReady: true,
  ...over,
})

const action = (key: FlowPlanAction["key"], over: Partial<FlowPlanAction> = {}): FlowPlanAction => ({
  key,
  domain: "suggestions",
  allowed: true,
  title: `titre ${key}`,
  why: `pourquoi ${key}`,
  cta: "Voir",
  href: "/admin/factures",
  message: null,
  mapsUrl: null,
  ...over,
})

const input = (over: Partial<FlowHomeInput> = {}): FlowHomeInput => ({
  canAct: true,
  plan: [],
  proposal: null,
  checkinCount: 0,
  instagram: { connected: false, lastPostAt: null },
  now: NOW,
  ...over,
})

describe("L136 — présentation en 3 écrans", () => {
  const base = { canAct: true, isSuperAdmin: false, available: true, actions: {} }

  it("affichée une fois, au propriétaire / admin, jamais en assistance", () => {
    expect(shouldShowIntro(base)).toBe(true)
    expect(shouldShowIntro({ ...base, actions: { flow_intro: { state: "done", at: NOW.toISOString() } } })).toBe(false)
    expect(shouldShowIntro({ ...base, isSuperAdmin: true })).toBe(false)
    expect(shouldShowIntro({ ...base, canAct: false })).toBe(false)
    expect(shouldShowIntro({ ...base, available: false })).toBe(false)
  })

  it("premier écran : bénéfice, « Suivant », « Passer » ; textes du pack, aucun prix ni emoji", () => {
    const out = html(createElement(FlowIntro, { storageKey: "x", onTry: () => {} }))
    expect(out).toContain("Je trouve des clients professionnels autour de vous.")
    expect(out).toContain("Suivant")
    expect(out).toContain("Passer")
    const p = pack.presentation
    expect(p.slides).toHaveLength(3)
    expect(p.slides[1].text).toBe(
      "Quand l'entretien approche ou que la météo menace un rendez-vous, je prépare le message : votre client le reçoit de votre part.",
    )
    expect(p.start).toBe("Essayer Flow")
    expect(JSON.stringify(p)).not.toMatch(/€|essai gratuit|remise|\p{Extended_Pictographic}/iu)
  })

  it("formule sans Flow : les 3 bénéfices et « Voir les formules », aucun prix", () => {
    const out = html(createElement(FlowOffer, { plansHref: "/admin/abonnement" }))
    for (const s of pack.presentation.slides) expect(out).toContain(s.title)
    expect(out).toContain("Voir les formules")
    expect(out).toContain('href="/admin/abonnement"')
    expect(out).not.toMatch(/€|\bjours? d'essai|%/)
    // Employé : pas de bouton vers l'abonnement.
    expect(html(createElement(FlowOffer, { plansHref: null }))).not.toContain("Voir les formules")
  })

  it("page : l'offre remplace le refus de formule", () => {
    const out = html(
      createElement(FlowPageView, {
        profile: null,
        plan: [],
        tenant: null,
        locked: "Flow n'est pas disponible avec votre formule.",
        offer: createElement(FlowOffer, { plansHref: "/admin/abonnement" }),
      }),
    )
    expect(out).toContain("Voir les formules")
    expect(out).not.toContain("Flow n'est pas disponible avec votre formule.")
    const page = readFileSync("app/admin/(dashboard)/flow/page.tsx", "utf8")
    expect(page).toContain("<FlowOffer")
  })

  it("Aujourd'hui : le questionnaire ne s'ouvre pas seul tant que la présentation n'a pas été vue", () => {
    const page = readFileSync("app/admin/(dashboard)/page.tsx", "utf8")
    expect(page).toMatch(/autoOpen=\{!isSuperAdmin && Boolean\(profile\?\.actions\[FLOW_INTRO_KEY\]\)\}/)
  })
})

describe("L136 — délais de relance proposés", () => {
  const p = getAutomationPack()
  const cases: Array<[string, number | null, boolean]> = [
    ["Protection céramique carrosserie, jantes et vitres 3 ans", 6, false],
    ["Protection hydrophobe", 6, true],
    ["Polissage", 6, true],
    ["Rénovation des optiques", 6, true],
    ["Correction de peinture", 6, true],
    ["Nettoyage complet", 3, false],
    ["Nettoyage intérieur", 3, true],
    ["Lavage intérieur", 3, true],
    ["Lavage premium", 1, true],
    ["Extérieur seul", 1, true],
    ["Formule Premium", 1, true],
    ["Pose de film", null, false],
    // Noms mixtes : le délai qui existait avant le lot (3 mois) ne change pas.
    ["Nettoyage complet + protection", 3, false],
    ["Nettoyage complet avec rénovation des plastiques", 3, false],
    ["Nettoyage complet + polissage", 3, false],
  ]
  it.each(cases)("%s → %s mois (accord exigé : %s)", (name, months, approval) => {
    expect(p.defaultFollowupMonths(name)).toBe(months)
    expect(p.defaultFollowupNeedsApproval(name)).toBe(approval)
    if (months !== null) expect(p.followupChoices).toContain(months)
  })

  it("réglages : phrase sous chaque réglage, « Voir le message » fermé au chargement, noms longs non coupés", () => {
    const out = html(
      createElement(AutomationSettings, {
        initial: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false },
        services: [{ id: 1, name: "Protection céramique carrosserie, jantes et vitres 3 ans", months: 6 }],
        choices: [1, 3, 6],
        previews: { weather: "MESSAGE-METEO", followup: "MESSAGE-RELANCE" },
      }),
    )
    expect(out).toContain(p.explain.weather)
    expect(out).toContain(p.explain.followups(false))
    expect(out).toContain(p.explain.autoSend)
    expect(out.match(/Voir le message/g)).toHaveLength(3)
    expect(out).not.toContain("MESSAGE-METEO")
    expect(out).not.toContain("truncate")
    expect(p.explain.followups(false)).toContain("après votre accord")
    expect(p.explain.followups(true)).not.toContain("après votre accord")
  })

  it("point après prestation : qui reçoit quoi, avec « Voir le message »", () => {
    const settings = { enabled: true, mode: "daily", callTime: "18:00", retired: [], autoAnswers: {}, inviteAnswered: true }
    const out = html(createElement(FlowCallSettings, { settings: settings as never, eachAvailable: true, preview: "SMS-POINT" }))
    expect(out).toContain("vous (pas vos clients) recevez un SMS")
    expect(out).toContain("Voir le message")
    expect(out).not.toContain("SMS-POINT")
    const t = getCallsPack().calls
    expect(t.explain({ mode: "each", smsOnly: true })).toMatch(/^Après chaque prestation/)
    expect(t.explain({ mode: "daily", smsOnly: false })).toContain("un appel ou un SMS")
  })
})

describe("L136 — corrections de relecture", () => {
  const p = getAutomationPack()

  it("envoi automatique : dit lesquels partent sans accord", () => {
    expect(p.explain.autoSend).toContain("Céramique et nettoyage complet partent ainsi.")
    expect(p.explain.autoSend).toContain("attendent votre accord tant que vous ne les avez pas confirmés")
    expect(p.explain.followups(true)).toContain("offre pour vos anciens clients")
  })

  it("un délai proposé d'office se confirme tel quel, seulement en envoi automatique", () => {
    const render = (autoSend: boolean, proposed: boolean) =>
      html(
        createElement(AutomationSettings, {
          initial: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: autoSend },
          services: [{ id: 1, name: "Lavage premium", months: 1, proposed }],
          choices: [1, 3, 6],
        }),
      )
    expect(render(true, true)).toContain("Confirmer ce délai")
    expect(render(true, false)).not.toContain("Confirmer ce délai")
    expect(render(false, true)).not.toContain("Confirmer ce délai")
    const page = readFileSync("app/admin/(dashboard)/flow/automatisations/page.tsx", "utf8")
    expect(page).toContain("getFollowupOverrides(companyId)")
  })

  it("point après prestation : le client peut ensuite recevoir un message", () => {
    expect(getCallsPack().calls.explain({ mode: "daily", smsOnly: true })).toContain(
      "votre client peut ensuite recevoir une demande d'avis ou une proposition de rendez-vous",
    )
  })

  it("Instagram pas encore activé : la présentation le dit", () => {
    const note = "La publication Instagram arrive bientôt."
    expect(html(createElement(FlowOffer, { plansHref: null, instagramNote: note }))).toContain(note)
    expect(html(createElement(FlowOffer, { plansHref: null }))).not.toContain(note)
    const page = readFileSync("app/admin/(dashboard)/flow/page.tsx", "utf8")
    expect(page).toContain("instagramNote={instagramNote}")
    expect(page).toContain("note: instagramNote")
  })

  it("assistance : pas de « Me le reproposer demain » sur les lignes qu'elle ne peut pas reporter", () => {
    const { items } = buildFlowHome(input({ plan: [action("share_work")], checkinCount: 1 }), pack)
    const out = html(createElement(FlowHomeActions, { items, tenant: null, onAuthorize: () => {}, canSnooze: false }))
    expect(out.match(/Me le reproposer demain/g)).toHaveLength(1)
  })

  it("les reports sont relus même sans le droit Flow", () => {
    const page = readFileSync("app/admin/(dashboard)/flow/page.tsx", "utf8")
    expect(page).toContain("getFlowProfile(company.id)")
  })
})

describe("L136 — page Flow", () => {
  it("chaque action dit ce qu'on y gagne", () => {
    for (const k of FLOW_ACTION_KEYS) expect(pack.actions[k].gain.length, k).toBeGreaterThan(10)
    const { items } = buildFlowHome(
      input({
        plan: [action("partners_outreach", { why: pack.actions.partners_outreach.gain })],
        proposal: { id: 7, kind: "followup", title: "Relancer Julie ?", detail: "Faite il y a 6 mois." },
        checkinCount: 1,
      }),
      pack,
    )
    expect(items.map((i) => i.gain)).toEqual([pack.home.gains.followup, pack.home.gains.checkin, pack.actions.partners_outreach.gain])
    // Jamais deux fois la même phrase sous une action.
    expect(items[2].detail).toBe("")
    expect(pack.home.tagline).toBe("Flow travaille pour vous : clients pros, relances, Instagram.")
  })

  it("boutons courts et « Me le reproposer demain » ; « Autoriser » sur l'accueil", () => {
    const { items } = buildFlowHome(
      input({ plan: [action("empty_day", { href: null, allowed: false })], checkinCount: 1 }),
      pack,
    )
    const out = html(createElement(FlowHomeActions, { items, tenant: null, onAuthorize: () => {} }))
    expect(out.match(/Me le reproposer demain/g)).toHaveLength(2)
    expect(out).toContain(">Autoriser<")
    expect(out).not.toContain("Autoriser Flow")
    expect(out).not.toContain("Plus tard")
    const week = html(createElement(FlowPlan, { actions: [action("share_work")], tenant: null, onAuthorize: () => {} }))
    expect(week).toContain("Me le reproposer demain")
    expect(week).not.toContain("Plus tard")
    for (const k of FLOW_ACTION_KEYS) {
      const [item] = buildFlowHome(input({ plan: [action(k, { cta: pack.actions[k].cta })] }), pack).items
      expect(item.kind === "plan" && item.action.cta, k).toMatch(/^(Chercher|Préparer|Voir)$/)
    }
  })

  it("« Me le reproposer demain » masque 24 h la proposition, le point et Instagram", () => {
    const all = input({
      proposal: { id: 7, kind: "followup", title: "t", detail: "d" },
      checkinCount: 1,
      instagram: { connected: true, lastPostAt: null },
    })
    expect(buildFlowHome(all, pack).items.map((i) => i.key)).toEqual(["proposal:7", "checkin", "instagram"])
    const memory = Object.fromEntries(
      ["proposal:7", "checkin", "instagram"].map((k) => [homeSnoozeKey(k), { state: "later" as const, at: NOW.toISOString() }]),
    )
    expect(buildFlowHome({ ...all, memory }, pack).items).toEqual([])
    const tomorrow = new Date(NOW.getTime() + 86_400_000)
    expect(buildFlowHome({ ...all, memory, now: tomorrow }, pack).items).toHaveLength(3)
    for (const k of ["proposal:7", "checkin", "instagram"]) expect(isHomeSnoozeTarget(k)).toBe(true)
    for (const k of ["flow_intro", "plan:share_work", "proposal:x", "proposal:", 7, null]) expect(isHomeSnoozeTarget(k)).toBe(false)
  })

  it("une seule entrée vers la recherche : jamais l'action et la carte en même temps", () => {
    const plan = [action("partners_outreach"), action("companies_outreach"), action("share_work")]
    const home = buildFlowHome(input({ plan }), pack)
    expect(home.items.map((i) => i.key)).toEqual(["plan:partners_outreach", "plan:share_work"])
    const shown = singleSearchEntry(home.items, [action("companies_outreach"), action("pricing_check")], true)
    expect(shown.showCard).toBe(false)
    expect(shown.week.map((a) => a.key)).toEqual(["pricing_check"])
    // Aucune action de recherche sur l'accueil : la carte, et plus d'action de recherche dans « Cette semaine ».
    const card = singleSearchEntry([], [action("prospect_followup"), action("companies_outreach"), action("pricing_check")], true)
    expect(card.showCard).toBe(true)
    expect(card.week.map((a) => a.key)).toEqual(["pricing_check"])
    // Prospection retirée : pas de carte, l'action reste (c'est là qu'on l'autorise).
    const refused = singleSearchEntry([], [action("companies_outreach")], false)
    expect(refused).toMatchObject({ showCard: false })
    expect(refused.week).toHaveLength(1)
  })

  it("« Chercher » ouvre la recherche de prospects ; prospection refusée : autorisation demandée", () => {
    const on = buildWeekPlan(defaultProfile(), ctx(), pack, NOW).find((a) => a.key === "partners_outreach")!
    expect(on).toMatchObject({ cta: "Chercher", href: "/admin/flow/prospects" })
    const refused = { ...defaultProfile(), permissions: { ...defaultPermissions(), prospecting: false } }
    expect(buildWeekPlan(refused, ctx(), pack, NOW).find((a) => a.key === "partners_outreach")).toMatchObject({ href: null, allowed: false })
  })

  it.each([
    [[], "Les avis rassurent les nouveaux clients."],
    [["Julie Bernard"], "Julie"],
    [["Julie Bernard", "DUPONT Paul"], "Julie et Paul"],
    [["Julie B.", "Paul D.", "Léa R."], "Julie, Paul et 1 autre"],
    [["Julie", "Paul", "Léa", "Marc", "Zoé"], "Julie, Paul et 3 autres"],
    [["", "  "], "vos 2 derniers clients"],
    [["???", "12", "x@y.fr"], "vos 3 derniers clients"],
    [[""], "votre dernier client"],
    [["", "Julie", "??"], "Julie et 2 autres"],
  ])("clients %j → %s", (names, expected) => {
    expect(pack.actions.review_requests.why({ businessName: "x", city: null, recentClients: names, emptyDayLabel: null })).toBe(expected)
  })

  it("noms illisibles : la demande d'avis reste proposée avec le bon nombre", () => {
    const raw = { profile: null, openWeekdays: [], bookedDates: [], recentClients: ["", "??"], pastClients: true }
    const counts = { businessName: "x", city: null, serviceCount: 1, openDayCount: 1, unpaidCount: 0, paymentsReady: false }
    const context = contextFromRaw(raw, counts, "2026-12-01", "x")
    const review = buildWeekPlan({ ...defaultProfile(), blockers: ["reviews"] }, context, pack, NOW).find((a) => a.key === "review_requests")
    expect(review?.why).toBe("vos 2 derniers clients")
    expect(summarizeNames(["M. Dupont"])).toMatchObject({ shown: ["Dupont"], others: 0, total: 1 })
  })

  it.each([
    ["Clément Durant", "Clément"],
    ["Durant", "Durant"],
    ["DURANT", "DURANT"],
    ["", null],
  ])("salutation « %s »", (name, first) => {
    expect(firstNameOf(name)).toBe(first)
    expect(pack.home.hello(firstNameOf(name))).toBe(first ? `Bonjour ${first}` : "Bonjour")
  })
})
