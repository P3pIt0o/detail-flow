import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L175 — relecture @51588d8a : Ticket confirmé par un envoi de formulaire, message exact, anciens Tickets. Base simulée. */
const h = vi.hoisted(() => ({
  inserted: [] as Array<Record<string, unknown>>,
  known: false,
  blocked: false,
  campaigns: [] as Array<Record<string, unknown>>,
  dbDown: false,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => {
  const chain = (rows: () => unknown[]) => {
    const q = {
      where: () => q,
      orderBy: () => q,
      limit: async () => {
        if (h.dbDown) throw new Error("base indisponible")
        return rows()
      },
    }
    return q
  }
  return {
    db: {
      // `subject` demandé : lecture des campagnes ; sinon la liste de blocage.
      select: (shape: Record<string, unknown>) => ({ from: () => chain(() => ("subject" in shape ? h.campaigns : h.blocked ? [{ email: "x" }] : [])) }),
      insert: () => ({
        values: (v: Record<string, unknown>) => ({
          onConflictDoNothing: () => ({
            returning: async () => {
              if (h.known) return []
              h.inserted.push(v)
              return [{ email: v.email }]
            },
          }),
        }),
      }),
    },
    pool: { query: async () => ({ rows: [] }) },
  }
})

import { GET, POST } from "@/app/marketing/formation/ticket/route"
import { listTicketArchive } from "@/app/marketing/formation/ticket/data"
import { signTicketChoice } from "@/lib/formation/store"

const URL_ = "https://www.detailflow.fr/formation/ticket"
const open = (t: string) => GET(new Request(`${URL_}?t=${encodeURIComponent(t)}`))
const confirm = (t: string) => POST(new Request(URL_, { method: "POST", body: new URLSearchParams({ t }) }))
const token = (country: string | null = "FR") => signTicketChoice("x@exemple.fr", country)!

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test")
  h.inserted = []
  h.known = false
  h.blocked = false
  h.campaigns = []
  h.dbDown = false
})

describe("L175 — ouvrir le lien n'inscrit personne", () => {
  it("GET : un bouton « Confirmer » en POST, aucune écriture (antivirus de messagerie)", async () => {
    const t = token()
    const res = await open(t)
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toContain('method="post"')
    expect(html).toContain(`value="${t}"`)
    expect(html).toContain("Confirmer mon inscription au Ticket")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(h.inserted).toEqual([])
  })
  it("un jeton suivi d'un ajout est refusé, jamais recopié dans la page", async () => {
    const res = await open(`${token()}."><script>alert(1)</script>`)
    expect(res.status).toBe(303)
    expect(res.headers.get("location")).toBe("/formation?ticket=expire")
  })
  it("POST : inscrit, puis revient sur l'accueil (303)", async () => {
    const res = await confirm(token())
    expect(res.status).toBe(303)
    expect(res.headers.get("location")).toBe("/formation?ticket=confirme")
    expect(h.inserted).toEqual([expect.objectContaining({ email: "x@exemple.fr", consent: true })])
  })
  it("POST sans corps de formulaire : rien, lien à refaire", async () => {
    const res = await POST(new Request(URL_, { method: "POST" }))
    expect(res.headers.get("location")).toBe("/formation?ticket=expire")
  })
})

describe("L175 — aucune confirmation quand le Ticket n'arrivera pas", () => {
  it("« Autre pays » : rien n'est inscrit et c'est dit", async () => {
    expect((await confirm(token(null))).headers.get("location")).toBe("/formation?ticket=pays")
    expect(h.inserted).toEqual([])
  })
  it("adresse désinscrite ou en erreur : dit, sans inscription", async () => {
    h.blocked = true
    expect((await confirm(token())).headers.get("location")).toBe("/formation?ticket=bloque")
    expect(h.inserted).toEqual([])
  })
  it("adresse déjà connue : dit « rien n'a été modifié »", async () => {
    h.known = true
    expect((await confirm(token())).headers.get("location")).toBe("/formation?ticket=connu")
  })
  it("chaque cas a son message à l'écran, et la case précise les pays", () => {
    const home = readFileSync("app/marketing/formation/page.tsx", "utf8")
    for (const k of ["pays", "bloque", "connu"]) expect(home).toMatch(new RegExp(`\\n  ${k}: "`))
    expect(readFileSync("app/marketing/formation/connexion/page.tsx", "utf8")).toContain("France, Belgique, Suisse et Luxembourg")
  })
})

describe("L175 — anciens Tickets dans la Bibliothèque", () => {
  it("date, sujet et titres des nouveautés envoyées", async () => {
    h.campaigns = [{ id: 3, sendDate: "2026-12-07", subject: "Vos nouveautés", items: [{ title: "Cartes cadeaux", body: "Texte." }] }]
    expect(await listTicketArchive()).toEqual([{ id: 3, date: "2026-12-07", subject: "Vos nouveautés", items: [{ title: "Cartes cadeaux", body: "Texte." }] }])
  })
  it("lecture en échec : liste vide, la page reste affichée", async () => {
    h.dbDown = true
    expect(await listTicketArchive()).toEqual([])
  })
  it("la page les affiche", () => {
    const page = readFileSync("app/marketing/formation/bibliotheque/page.tsx", "utf8")
    expect(page).toContain("listTicketArchive()")
    expect(page).toContain("Les anciens Tickets")
  })
})
