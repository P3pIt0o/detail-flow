import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L179 — corrections après revue : un test par point. */
const state = vi.hoisted(() => ({ log: [] as string[], failServices: false, imported: false }))

vi.mock("server-only", () => ({}))
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))
vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm")
  // `where` renvoie une ligne pour l'appartenance, et les réponses demandées ; `tx` note ses écritures.
  const reader = () => ({
    from: (table: Parameters<typeof getTableName>[0]) => ({
      where: () => {
        const name = getTableName(table)
        const rows =
          name === "company_members"
            ? [{ id: 1 }]
            : name === "formation_answers"
              ? [{ key: "formules", value: [{ nom: "Premium", contenu: "", prixCents: 5000, dureeMin: 60 }] }]
              : []
        return { limit: async () => rows, then: (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok) }
      },
    }),
  })
  const writer = (scope: string) => (table: Parameters<typeof getTableName>[0]) => ({
    values: () => ({
      onConflictDoNothing: () => ({
        returning: async () => {
          const name = getTableName(table)
          state.log.push(`${scope}:${name}`)
          if (name === "services" && state.failServices) throw new Error("panne")
          return name === "formation_imports" && state.imported ? [] : [{ id: 1 }]
        },
      }),
    }),
  })
  const db = {
    select: reader,
    insert: writer("hors-transaction"),
    transaction: async (fn: (tx: unknown) => unknown) => fn({ select: reader, insert: writer("tx") }),
  }
  return { db, pool: { query: async () => ({ rows: [] }) } }
})

import etapes from "@/content/formation/etapes-lancer.json"
import { MAGIC_LINK_LIMITS, allowMagicLink } from "@/lib/auth"
import { buildFlowProposal, confirmFlowImport } from "@/lib/formation/flow-import"
import { homeHeadline, parseAnswer } from "@/lib/formation/progress"
import { stepsOfPath } from "@/lib/formation/content"

const read = (p: string) => readFileSync(p, "utf8")

beforeEach(() => {
  state.log = []
  state.failServices = false
  state.imported = false
})

describe("L179 — premier client : un seul jalon", () => {
  it("plus de case « premier » ; le bouton est le bouton plein", () => {
    const step = JSON.stringify(etapes)
    expect(step).not.toContain('"key":"premier"')
    const src = read("components/formation/first-client.tsx")
    const button = src.slice(0, src.indexOf("J&apos;ai mon premier client\n")).split("<button").at(-1)!
    expect(button).toContain('className="fm-btn disabled:opacity-50"')
  })
})

describe("L179 — objets d'e-mail : réponses bornées à la taille du groupe", () => {
  it("objet sans entreprise : 0", () => {
    expect(parseAnswer("campagne", { entreprises: ["a", "b", "c", "d"], reponses: [20, 3, 0] })?.value).toMatchObject({ reponses: [2, 1, 0] })
    expect(parseAnswer("campagne", { entreprises: ["a"], reponses: [0, 5, 5] })?.value).toMatchObject({ reponses: [0, 0, 0] })
  })
  it("le detailer est prévenu de ne pas réordonner la liste", () => {
    expect(read("components/formation/first-client.tsx")).toMatch(/ne change plus l&apos;ordre de la liste/)
  })
})

describe("L179 — accueil", () => {
  it("reflet sur le titre", () => {
    expect(read("app/marketing/formation/page.tsx")).toMatch(/<span className="fm-reflet">\{homeHeadline\(done, won\)\}<\/span>/)
  })
  it("après « Réservé », le titre ne propose plus de « prendre » un premier client", () => {
    const all = new Set(stepsOfPath("demarrer").map((s) => s.key))
    expect(homeHeadline(all, true)).toBe("Tu as réservé ton premier client")
    expect(homeHeadline(new Set(), true)).toBe("Premier client réservé. Encore 6 étapes au parcours Démarrer")
    expect(homeHeadline(new Set())).toBe("Encore 6 étapes et tu peux prendre ton premier client")
  })
  it("lien de connexion mort : message et renvoi vers la connexion", () => {
    const src = read("app/marketing/formation/page.tsx")
    expect(src).toMatch(/expiré ou a déjà servi/)
    expect(src).toMatch(/<Public ticket=\{ticket\} linkFailed=\{!!sp\?\.error\} \/>/)
  })
  it("case Ticket cochée : un lien mort revient aussi sur /formation", () => {
    expect(read("app/marketing/formation/actions.ts")).toMatch(/errorCallbackURL: "\/formation" \}/)
  })
})

describe("L179 — lien Prospects : droit contrôlé côté serveur", () => {
  it("showFlow et droit `flow` de l'entreprise de la session", () => {
    const src = read("app/marketing/formation/etape/[key]/page.tsx")
    expect(src).toMatch(/showFlow\(\{ customSiteKey: ctx\.tenant\.customSiteKey \?\? null \}\)/)
    expect(src).toMatch(/canUseFeature\(ctx\.tenant\.id, "flow"\)/)
    expect(src).toMatch(/prospects=\{prospects\}/)
  })
})

/** Fausse table des demandes de lien : lignes gardées, suppression par identifiant. */
function limiter() {
  let rows: Array<{ id: number; hash: unknown }> = []
  let id = 0
  const query = async (text: string, values: unknown[]) => {
    if (text.startsWith("INSERT")) {
      rows.push({ id: ++id, hash: values[0] })
      return { rows: [{ id }] }
    }
    if (text.startsWith("DELETE") && text.includes("ANY")) rows = rows.filter((r) => !(values[0] as number[]).includes(r.id))
    return { rows: text.startsWith("SELECT") ? [{ n: rows.filter((r) => r.hash === values[0]).length }] : [] }
  }
  return { query, size: () => rows.length }
}

describe("L179 — demandes de lien refusées non enregistrées", () => {
  it("un refus (adresse ou IP) ne laisse aucune ligne", async () => {
    const f = limiter()
    for (let i = 0; i < MAGIC_LINK_LIMITS.email.max; i++) await allowMagicLink("x@exemple.fr", "1.2.3.4", f.query)
    const size = f.size()
    for (let i = 0; i < 5; i++) expect(await allowMagicLink("x@exemple.fr", "1.2.3.4", f.query)).toBe(false)
    expect(f.size()).toBe(size)
  })
})

describe("L179 — reprise par Flow en une transaction", () => {
  it("marqueur d'abord, puis les prestations, tout dans la transaction", async () => {
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: true, created: 1 })
    expect(state.log).toEqual(["tx:formation_imports", "tx:services"])
  })
  it("déjà reprise (double envoi) : aucune prestation", async () => {
    state.imported = true
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: false, created: 0 })
    expect(state.log).toEqual(["tx:formation_imports"])
  })
  it("panne au milieu : l'erreur remonte, la base annule la transaction", async () => {
    state.failServices = true
    await expect(confirmFlowImport("a", 1)).rejects.toThrow("panne")
  })
  it("seule la façon de démarcher : phrase propre", () => {
    const all = new Set(["demarrer", "lancer"].flatMap((p) => stepsOfPath(p as "demarrer").map((s) => s.key)))
    expect(buildFlowProposal({ demarchage: "email" }, all)!.line).toBe("Flow · retrouve la façon de démarcher choisie dans la formation.")
  })
})
