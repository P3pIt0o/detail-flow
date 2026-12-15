import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderNewsletter } from "@/lib/newsletter/template"
import { loadFormationLines } from "@/lib/newsletter/campaign"

const read = (p: string) => readFileSync(p, "utf8")

const base = {
  items: [{ title: "Une nouveauté", body: "Texte." }],
  kind: "account" as const,
  source: null,
  unsubscribeUrl: "https://detailflow.fr/u",
  baseUrl: "https://detailflow.fr",
}
const step = { title: "Calculer ton taux horaire réel", href: "/formation/etape/taux-horaire" }

describe("L175 — ligne « Ta prochaine étape » dans le Ticket", () => {
  it("présente en HTML et en texte, avec le lien de l'étape, au-dessus du bouton", () => {
    const m = renderNewsletter({ ...base, formationStep: step })
    expect(m.html).toContain("Ta prochaine étape : Calculer ton taux horaire réel")
    expect(m.html).toContain('href="https://detailflow.fr/formation/etape/taux-horaire"')
    expect(m.html.indexOf("Ta prochaine étape")).toBeLessThan(m.html.indexOf("Ouvrir mon espace"))
    expect(m.text).toContain("Ta prochaine étape : Calculer ton taux horaire réel")
    expect(m.text).toContain("https://detailflow.fr/formation/etape/taux-horaire")
  })

  it("absente sans étape : Ticket inchangé", () => {
    const sans = renderNewsletter({ ...base, date: new Date("2026-12-15T10:00:00Z") })
    const nul = renderNewsletter({ ...base, date: new Date("2026-12-15T10:00:00Z"), formationStep: null })
    expect(sans.html).not.toContain("prochaine étape")
    expect(nul).toEqual(sans)
  })

  it("titre échappé et ramené sur une ligne ; lien hors formation refusé", () => {
    const m = renderNewsletter({ ...base, formationStep: { title: "<b>x</b>\ny", href: step.href } })
    expect(m.html).not.toContain("<b>x</b>")
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt; y")
    for (const href of ["https://evil.example", "//evil.example", "/admin"]) {
      expect(renderNewsletter({ ...base, formationStep: { title: "t", href } }).html).not.toContain("prochaine étape")
    }
  })
})

describe("L175 — lecture de la progression pour le Ticket", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined))
  afterEach(() => vi.restoreAllMocks())

  it("chaque adresse ne reçoit que sa propre étape", async () => {
    const lines = await loadFormationLines(async () => new Map([["a@exemple.fr", step]]), ["a@exemple.fr", "b@exemple.fr"])
    expect(lines.get("a@exemple.fr")).toEqual(step)
    expect(lines.get("b@exemple.fr")).toBeUndefined()
  })

  it("lecture en échec (migration absente) : le Ticket part sans la ligne", async () => {
    const lines = await loadFormationLines(async () => {
      throw new Error("relation formation_progress does not exist")
    }, ["a@exemple.fr"])
    expect(lines.size).toBe(0)
  })

  it("sans lecture branchée ou sans destinataire : aucun accès", async () => {
    const spy = vi.fn(async () => new Map())
    expect((await loadFormationLines(undefined, ["a@exemple.fr"])).size).toBe(0)
    expect((await loadFormationLines(spy, [])).size).toBe(0)
    expect(spy).not.toHaveBeenCalled()
  })

  it("l'envoi programmé branche la lecture, et la ligne suit l'adresse du destinataire", () => {
    const campaign = read("lib/newsletter/campaign.ts")
    expect(campaign).toMatch(/nextStepsForTicket\(emails\)/)
    expect(campaign).toMatch(/formationStep: formationLines\.get\(r\.email\)/)
  })

  it("la lecture ne prend que les personnes ayant commencé la formation", () => {
    const store = read("lib/formation/store.ts")
    const fn = store.slice(store.indexOf("export async function nextStepsForTicket"))
    for (const table of ["formationProgress", "formationChecks", "formationAnswers"]) expect(fn).toContain(`from(${table})`)
    expect(fn).toMatch(/started\.has\(/)
  })
})

describe("L175 — Plus › Formation passe par l'admin", () => {
  it("la page /admin/formation ne fait que rediriger vers la formation publique", () => {
    const page = read("app/admin/(dashboard)/formation/page.tsx")
    expect(page).toMatch(/redirect\(/)
    expect(page).toMatch(/marketingOrigin\(/)
    expect(page).not.toMatch(/@\/lib\/db|searchParams|companyId/)
  })
})
