import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L132 — page Flow : en-tête, 3 actions max (ordre D2), journal, textes du pack. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({}))

import { briefHasContent, buildFlowHome, buildJournal, FLOW_HOME_MAX, journalTime, type FlowHomeInput } from "@/lib/flow/home"
import type { FlowPlanAction } from "@/lib/flow/plan"
import { getFlowPack } from "@/lib/flow/packs"
import { getFlowPack as getCallsPack } from "@/lib/flow/pack"
import { FlowHomeActions, FlowJournal } from "@/components/flow/flow-home"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { defaultProfile } from "@/lib/flow/types"

const pack = getFlowPack()
const NOW = new Date("2026-11-30T10:00:00Z")
const DAY = 86_400_000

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

const input = (over: Partial<FlowHomeInput> = {}): FlowHomeInput => ({
  canAct: true,
  plan: [],
  proposal: null,
  checkinCount: 0,
  instagram: { connected: false, lastPostAt: null },
  now: NOW,
  ...over,
})

const proposal = { id: 7, kind: "followup" as const, title: "Relancer Julie B. ?", detail: "Prestation faite il y a 6 mois." }
const weather = { id: 8, kind: "weather" as const, title: "Pluie forte prévue demain", detail: "Proposer un autre créneau ?" }

describe("L132 — actions du jour", () => {
  it("0 action → « Tout est à jour… »", () => {
    const h = buildFlowHome(input(), pack)
    expect(h.items).toEqual([])
    expect(h.say).toBe("Tout est à jour. Je vous préviens dès qu'il y a quelque chose.")
  })

  it("1 action → « Voici ce que je vous propose aujourd'hui. »", () => {
    const h = buildFlowHome(input({ proposal }), pack)
    expect(h.say).toBe("Voici ce que je vous propose aujourd'hui.")
    expect(h.items).toHaveLength(1)
    expect(h.items[0]).toMatchObject({ kind: "proposal", proposalId: 7, cta: "Envoyer", title: proposal.title })
  })

  it("5 sources → exactement 3, argent d'abord puis météo/relance puis point après prestation", () => {
    const h = buildFlowHome(
      input({
        plan: [action("review_requests"), action("invoices_followup"), action("empty_day")],
        proposal,
        checkinCount: 2,
        instagram: { connected: true, lastPostAt: null },
      }),
      pack,
    )
    expect(FLOW_HOME_MAX).toBe(3)
    expect(h.items.map((i) => i.key)).toEqual(["plan:invoices_followup", "plan:empty_day", "proposal:7"])
  })

  it("ordre complet D2 : point après prestation avant les autres actions du plan, Instagram en dernier", () => {
    const h = buildFlowHome(
      input({ plan: [action("review_requests")], checkinCount: 1, instagram: { connected: true, lastPostAt: null } }),
      pack,
    )
    expect(h.items.map((i) => i.key)).toEqual(["checkin", "plan:review_requests", "instagram"])
    expect(h.items[0]).toMatchObject({ kind: "link", href: "#flow-points", cta: "Voir" })
    expect(h.items[2]).toMatchObject({ kind: "link", href: "/admin/flow/instagram/nouvelle", cta: "Préparer" })
  })

  it("employé : aucune action, et jamais « Tout est à jour » (revue métier)", () => {
    const h = buildFlowHome(input({ canAct: false, proposal, checkinCount: 3, plan: [action("invoices_followup")] }), pack)
    expect(h.items).toEqual([])
    expect(h.say).toBe(pack.home.sayReadOnly)
    expect(h.say).not.toContain("Tout est à jour")
  })

  it("plan indisponible (formule, migration) sans autre action : le message s'affiche en tête (revue métier)", () => {
    expect(buildFlowHome(input({ locked: "Flow n'est pas disponible avec votre formule." }), pack).say).toBe(
      "Flow n'est pas disponible avec votre formule.",
    )
    // une proposition existe quand même : Flow la présente
    expect(buildFlowHome(input({ locked: "x", proposal }), pack).say).toBe("Voici ce que je vous propose aujourd'hui.")
  })

  it("météo : « Voir » ouvre l'écran Aujourd'hui (Oui / Non), jamais d'envoi en un clic (aperçu validé)", () => {
    const [item] = buildFlowHome(input({ proposal: weather }), pack).items
    expect(item).toMatchObject({ kind: "link", key: "proposal:8", href: "/admin", cta: "Voir" })
  })

  it("Instagram : seulement si connecté ET rien depuis 7 jours (inconnu = rien)", () => {
    const ig = (connected: boolean, lastPostAt: Date | null | undefined) =>
      buildFlowHome(input({ instagram: { connected, lastPostAt } }), pack).items.map((i) => i.key)
    expect(ig(false, null)).toEqual([])
    expect(ig(true, new Date(NOW.getTime() - 3 * DAY))).toEqual([])
    expect(ig(true, undefined)).toEqual([])
    expect(ig(true, new Date(NOW.getTime() - 7 * DAY))).toEqual(["instagram"])
    expect(ig(true, null)).toEqual(["instagram"])
  })
})

describe("L132 — bloc L130 sur Aujourd'hui", () => {
  it("vide → non rendu ; proposition, offre ou envois en cours → rendu", () => {
    expect(briefHasContent(null)).toBe(false)
    expect(briefHasContent({ proposal: null, season: null, sending: 0 })).toBe(false)
    expect(briefHasContent({ proposal, season: null, sending: 0 })).toBe(true)
    expect(briefHasContent({ proposal: null, season: null, sending: 2 })).toBe(true)
  })
})

describe("L132 — « Ce que j'ai fait pour vous »", () => {
  const at = (iso: string) => new Date(iso)
  it("heure aujourd'hui, « hier », sinon date courte, dans le fuseau du tenant", () => {
    expect(journalTime(at("2026-11-30T08:12:00Z"), NOW, "Europe/Paris", "hier")).toBe("09:12")
    expect(journalTime(at("2026-11-29T08:12:00Z"), NOW, "Europe/Paris", "hier")).toBe("hier")
    // 23:30 UTC le 29 = 00:30 le 30 à Paris : aujourd'hui
    expect(journalTime(at("2026-11-29T23:30:00Z"), NOW, "Europe/Paris", "hier")).toBe("00:30")
    expect(journalTime(at("2026-11-12T08:12:00Z"), NOW, "Europe/Paris", "hier")).toBe("12 nov.")
    expect(journalTime(at("2026-11-30T08:12:00Z"), NOW, "Pas/UnFuseau", "hier")).toBe("09:12")
  })

  it("5 lignes max, plus récent d'abord, noms courts", () => {
    const entries = Array.from({ length: 7 }, (_, i) => ({
      at: new Date(NOW.getTime() - (7 - i) * 3_600_000),
      kind: (i % 2 ? "review" : "followup") as "review" | "followup",
      name: `Julie Bernard${i}`,
    }))
    const lines = buildJournal(entries, NOW, "Europe/Paris", pack)
    expect(lines).toHaveLength(5)
    expect(lines[0].text).toBe("Relance envoyée à Julie B.")
    expect(lines[1].text).toBe("Demande d'avis envoyée à Julie B.")
    expect(lines.map((l) => l.time)).toEqual(["10:00", "09:00", "08:00", "07:00", "06:00"])
    expect(buildJournal([{ at: NOW, kind: "season", name: null }], NOW, "Europe/Paris", pack)[0].text).toBe(
      "Offre de saison envoyée à un client",
    )
  })
})

describe("L132 — rendu", () => {
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)

  it("actions : une phrase, un bouton principal et « Me le reproposer demain »", () => {
    const { items } = buildFlowHome(input({ proposal, checkinCount: 1 }), pack)
    const out = html(createElement(FlowHomeActions, { items, tenant: null, onAuthorize: () => {} }))
    expect(out).toContain(proposal.title)
    expect(out).toContain("Envoyer")
    expect(out).toContain("Voir")
    expect(out.match(/Me le reproposer demain/g)).toHaveLength(2)
  })

  it("journal : titre et lignes ; vide → rien", () => {
    expect(html(createElement(FlowJournal, { lines: [] }))).toBe("")
    const out = html(createElement(FlowJournal, { lines: [{ key: "a", time: "09:12", text: "Relance envoyée à Julie B." }] }))
    expect(out).toContain("Ce que j&#x27;ai fait pour vous")
    expect(out).toContain("09:12")
  })

  it("page Flow : réglages repliés sous « Réglages de Flow »", () => {
    const answered = { ...defaultProfile(), answeredAt: "2026-11-01T00:00:00Z" }
    const out = html(createElement(FlowPageView, { profile: answered, plan: [], tenant: null }))
    expect(out).toMatch(/<details[^>]*>\s*<summary[^>]*>[^]*Réglages de Flow/)
    expect(out).not.toMatch(/<details[^>]* open/)
    expect(out).toContain("Mes réponses au questionnaire")
  })

  it("pack : nouveau texte du point après prestation", () => {
    expect(getCallsPack().calls.checkin.empty).toBe("Aucune prestation à passer en revue pour l'instant.")
    expect(pack.home.hello("Clément")).toBe("Bonjour Clément")
    expect(pack.home.hello(null)).toBe("Bonjour")
  })
})
