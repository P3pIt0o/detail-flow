import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L156 — 3 onglets, redirections, mise en route, état vide, vocabulaire. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/mise-en-route-actions", () => ({}))

import { EarningsBanner } from "@/components/flow/earnings-banner"
import { FlowTabs } from "@/components/flow/flow-tabs"
import { FlowSetup, SETUP_QUESTIONS } from "@/components/flow/onboarding"
import { UpToDate } from "@/components/flow/today-view"
import { lastWeekRange, lastWeekSentence } from "@/lib/flow/pros"

const read = (p: string) => readFileSync(p, "utf8")
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/&#x27;/g, "'")

describe("L156 — onglets et anciennes adresses", () => {
  it("3 onglets, le tenant conservé ; « Réglages » réservé au gérant", () => {
    const out = html(createElement(FlowTabs, { active: "today", tenant: "eclat" }))
    for (const label of ["Aujourd'hui", "Clients pros", "Réglages"]) expect(out).toContain(label)
    expect(out).toContain("/admin/flow/clients-pros?tenant=eclat")
    expect(out.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html(createElement(FlowTabs, { active: "today", tenant: null, managers: false }))).not.toContain("Réglages")
  })

  it.each(["relances", "automatisations"])("/admin/flow/%s redirige vers Réglages, après contrôle du rôle", (name) => {
    const page = read(`app/admin/(dashboard)/flow/${name}/page.tsx`)
    expect(page).toMatch(/await requireCompanyMember\([A-Z_]+\)[\s\S]*redirect\(withTenant\("\/admin\/flow\/reglages"/)
  })
})

describe("L156 — mise en route", () => {
  it("3 questions, « Passer », choix conseillé", () => {
    const out = html(createElement(FlowSetup))
    expect(SETUP_QUESTIONS).toHaveLength(3)
    expect(out).toContain("Question 1 sur 3")
    expect(out).toContain("Passer, je réglerai plus tard")
    expect(out).toContain("Conseillé")
  })

  it("une seule fois par entreprise, gérants seulement, jamais en assistance", () => {
    const page = read("app/admin/(dashboard)/flow/page.tsx")
    expect(page).toContain("const manager = canAct && !ctx.isSuperAdmin")
    expect(page).toContain("if (view && !view.setupDone)")
  })
})

describe("L156 — écran Aujourd'hui", () => {
  it("état vide : une seule idée, aucune phrase contradictoire", () => {
    const out = html(createElement(UpToDate, { idea: null, tenant: null, canSnooze: true, mark: null }))
    expect(out).toContain("Tout est à jour")
    expect(out).toContain("Ajouter des photos")
    expect(out).not.toMatch(/À faire maintenant|proposition/i)
  })

  it("sans réservation obtenue : aucun montant affiché", () => {
    const out = html(createElement(EarningsBanner, { earnings: { cents: 0, count: 0, messages: 4, details: [] } }))
    expect(out.replace(/<[^>]*>/g, "")).not.toMatch(/\d|€/)
  })

  it("avec réservations : montant, rendez-vous et messages réels", () => {
    const out = html(createElement(EarningsBanner, { earnings: { cents: 24000, count: 3, messages: 12, details: [] } }))
    expect(out).toContain("240")
    expect(out).toContain("3 rendez-vous obtenus, 12 messages envoyés")
  })
})

describe("L156 — bilan des clients pros", () => {
  it("semaine précédente au fuseau de l'entreprise, masqué si tout est à zéro", () => {
    expect(lastWeekRange(new Date("2026-12-09T10:00:00Z"), "Europe/Paris")).toEqual({ from: "2026-11-30", to: "2026-12-07" })
    expect(lastWeekSentence({ messages: 0, replies: 0, meetings: 0 })).toBeNull()
    expect(lastWeekSentence({ messages: 6, replies: 1, meetings: 1 })).toBe("6 messages envoyés, 1 réponse, 1 rendez-vous.")
  })
})

describe("L156 — vocabulaire et charte", () => {
  const screens = [
    "app/admin/(dashboard)/flow/page.tsx",
    "app/admin/(dashboard)/flow/clients-pros/page.tsx",
    "app/admin/(dashboard)/flow/reglages/page.tsx",
    "components/flow/flow-tabs.tsx",
    "components/flow/today-view.tsx",
    "components/flow/proposal-list.tsx",
    "components/flow/earnings-banner.tsx",
    "components/flow/onboarding.tsx",
    "components/flow/settings-view.tsx",
    "components/flow/pros-view.tsx",
    "components/flow/week-plan.tsx",
    "components/flow/flow-page-view.tsx",
    "lib/flow/lines.ts",
  ]
  /** Textes seulement : chaînes entre guillemets et texte JSX (les noms internes ne comptent pas). */
  const withoutComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
  const visible = (src: string) =>
    [...withoutComments(src).matchAll(/"([^"\n]*\s[^"\n]*)"|>([^<>{}\n]*[a-zà-ÿ][^<>{}\n]*)</gi)]
      .map((x) => x[1] ?? x[2])
      // Un morceau de code pris entre deux guillemets n'est pas un texte affiché.
      .filter((text) => !/\?\.|[=!]==|&&|\|\|/.test(text))
      .join("\n")

  it.each(screens)("%s : ni « mission » ni « plan », ni emoji, ni mention d'IA", (file) => {
    const src = read(file)
    expect(visible(src)).not.toMatch(/\bmissions?\b|\bplans?\b/i)
    expect(src).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(visible(src)).not.toMatch(/\bIA\b|intelligence artificielle|\bGPT\b|\bClaude\b/)
  })

  it("les textes du métier ne disent plus « plan de la semaine »", () => {
    for (const file of ["lib/flow/packs/detailing/agent.ts", "lib/flow/packs/detailing/daily.ts", "lib/flow/packs/detailing/index.ts"]) {
      expect(withoutComments(read(file)), file).not.toMatch(/plan de la semaine|votre plan|mon plan|Missions en cours/i)
    }
  })
})
