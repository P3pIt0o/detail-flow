import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L175 — décision de Clément (12/12) et dernières corrections de relecture. */
const state = vi.hoisted(() => ({
  host: "www.detailflow.fr",
  sent: [] as Array<{ to: string; subject: string; html: string }>,
}))

vi.mock("@/lib/db", () => ({ db: {}, pool: { query: async () => ({ rows: [] }) } }))
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; subject: string; html: string }) => {
    state.sent.push(m)
    return { ok: true }
  },
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: state.host }) }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))
vi.mock("@/app/marketing/formation/actions", () => ({ saveAnswerAction: vi.fn(), toggleCheckAction: vi.fn() }))

import FormationRedirect from "@/app/admin/(dashboard)/formation/page"
import { AnswerForm } from "@/components/formation/answer-form"
import { Calculator } from "@/components/formation/calculators"
import { Checks } from "@/components/formation/checks"
import { sendMagicLinkEmail } from "@/lib/auth"
import { computeHourlyRate, parseDecimalInput } from "@/lib/formation/calculators"
import { STEPS } from "@/lib/formation/content"
import { parseAnswer } from "@/lib/formation/progress"

const read = (p: string) => readFileSync(p, "utf8")
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll("&#x27;", "'")

const PHRASE = "Si tu ouvres ton espace DetailFlow, Flow peut ajouter tes formules à tes prestations, avec ton accord."

describe("L175 — Flow ne promet que les formules (décision de Clément)", () => {
  it("phrase exacte sous les outils à réponse et sous les calculateurs", () => {
    for (const k of ["statut", "materiel", "formules"]) {
      const out = html(createElement(AnswerForm, { stepKey: k, answers: {} }))
      expect(out, k).toContain(PHRASE)
      expect(out, k).not.toContain("s'en sert")
    }
    for (const id of ["taux-horaire", "ceramique", "deplacement"] as const) {
      const out = html(createElement(Calculator, { id, signedIn: true }))
      expect(out, id).toContain(PHRASE)
      expect(out, id).not.toContain("s'en sert")
    }
  })
  it("page de reprise : « reprendre tes formules de la formation »", () => {
    const page = read("app/marketing/formation/reprise/page.tsx")
    expect(page).toContain("reprendre tes formules de la formation")
    expect(page).not.toContain("reprendre tes réponses")
  })
  it("l'entreprise visée est nommée avant la confirmation", () => {
    expect(read("app/marketing/formation/reprise/page.tsx")).toMatch(/\{ctx\.tenant\.name\}/)
  })
  it("sous une checklist : la phrase « réponses gardées », seulement une fois connecté", () => {
    const props = { stepKey: "outil:etat-des-lieux", items: [{ key: "plaque", label: "Plaque" }], initial: [] }
    expect(html(createElement(Checks, { ...props, signedIn: true }))).toContain("Tes réponses sont gardées sur ton compte.")
    expect(html(createElement(Checks, { ...props, signedIn: false }))).not.toContain("gardées")
  })
})

describe("L175 — taux de cotisations vide ou illisible", () => {
  const base = { chargesCents: 40_000, revenuCents: 200_000, heures: 80 }
  it("champ vide, « 21,2% » ou texte : pas un nombre (et pas 0)", () => {
    for (const raw of ["", "   ", "21,2%", "abc"]) expect(parseDecimalInput(raw), raw).toBeNaN()
    expect(parseDecimalInput("21,2")).toBe(21.2)
    expect(parseDecimalInput("0")).toBe(0)
    expect(parseDecimalInput("1 200")).toBe(1200)
  })
  it("aucun résultat sans taux ; 0 saisi donne un résultat", () => {
    expect(computeHourlyRate({ ...base, tauxBp: Number.NaN })).toBeNull()
    expect(computeHourlyRate({ ...base, tauxBp: 0 })).not.toBeNull()
  })
  it("aucun enregistrement côté serveur sans taux", () => {
    const v = { ...base, resultCents: 4000 }
    expect(parseAnswer("taux-horaire", v)).toBeNull()
    expect(parseAnswer("taux-horaire", { ...v, tauxBp: null })).toBeNull()
    expect(parseAnswer("taux-horaire", { ...v, tauxBp: 0 })).not.toBeNull()
  })
})

describe("L175 — e-mail de connexion et Ticket", () => {
  beforeEach(() => {
    state.sent = []
  })
  const link = (callback: string) =>
    `https://detailflow.fr/api/auth/magic-link/verify?token=abc&callbackURL=${encodeURIComponent(callback)}`
  const hrefs = () =>
    [...state.sent[0].html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&")).filter((h) => /magic-link|formation\/ticket/.test(h))
  const callbackOf = (h: string) => new URL(h).searchParams.get("callbackURL")

  it("case cochée : deux boutons, seul celui du Ticket mène à la confirmation", async () => {
    await sendMagicLinkEmail({ email: "x@exemple.fr", url: link("/formation/ticket?t=jeton") })
    const out = state.sent[0].html
    expect(out).toContain("Ouvrir la formation")
    expect(out).toContain("Confirmer mon inscription au Ticket")
    const open = hrefs().filter((h) => callbackOf(h) === "/formation")
    const confirm = hrefs().filter((h) => h === "https://detailflow.fr/formation/ticket?t=jeton")
    expect(open).toHaveLength(1)
    expect(confirm).toHaveLength(1)
    expect(open.length + confirm.length).toBe(hrefs().length)
    // Le lien à copier-coller n'inscrit personne.
    expect(out.slice(out.indexOf("copie-colle"))).not.toContain("ticket")
  })
  it("sans la case : un seul bouton, aucune mention du Ticket", async () => {
    await sendMagicLinkEmail({ email: "x@exemple.fr", url: link("/formation") })
    expect(state.sent[0].html).not.toContain("Ticket")
    expect(hrefs()).toEqual([link("/formation")])
  })
})

describe("L175 — Plus › Formation depuis l'hôte d'une entreprise", () => {
  it("mène à la connexion de la formation sur le domaine public", async () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
    state.host = "lavage-pro.detailflow.fr"
    await expect(FormationRedirect()).rejects.toThrow(/redirect:https:\/\/(www\.)?detailflow\.fr\/formation\/connexion$/)
    state.host = "www.detailflow.fr"
    await expect(FormationRedirect()).rejects.toThrow(/redirect:\/formation$/)
    vi.unstubAllEnvs()
  })
  it("l'écran de connexion prévient pour le mot de passe jamais confirmé", () => {
    const page = read("app/marketing/formation/connexion/page.tsx")
    expect(page).toContain("mot de passe oublié")
    expect(page).toContain("/admin/mot-de-passe-oublie")
  })
})

describe("L175 — « Le faire dans DetailFlow »", () => {
  it("chaque bloc donne le chemin « Plus › … » ; « clients pros » a le sien", () => {
    for (const s of STEPS) if (s.daf) expect(s.daf.text, s.key).toContain("Plus › ")
    const pros = STEPS.find((s) => s.key === "clients-pros")!
    expect(pros.daf).toMatchObject({ href: "/admin/factures" })
    expect(pros.daf!.text).toContain("Plus › Devis & factures")
  })
  it("sous chaque bloc : créer son espace gratuitement", () => {
    const page = read("app/marketing/formation/etape/[key]/page.tsx")
    expect(page).toContain("Pas encore d&apos;espace ?")
    expect(page).toContain('href="/demarrer"')
  })
  it("aucune statistique sans source", () => {
    expect(STEPS.find((s) => s.key === "premiers-clients")!.probleme).not.toContain("premier frein cité")
  })
})
