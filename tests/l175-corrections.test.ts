import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({ db: {}, pool: { query: async () => ({ rows: [] }) } }))
// Better Auth ne peut pas s'initialiser sur la base simulée : seules nos fonctions sont testées ici.
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))

import { MAGIC_LINK_LIMITS, allowMagicLink, markEmailVerified, sendPasswordSetupIfNoPassword } from "@/lib/auth"
import { planFeature } from "@/lib/licensing/registry"
import { STEPS, COMING_SOON, stepsOfPath } from "@/lib/formation/content"
import { buildDossier, completedPaths, parseAnswer } from "@/lib/formation/progress"
import { buildFlowProposal } from "@/lib/formation/flow-import"

const read = (p: string) => readFileSync(p, "utf8")

/** Fausse table `formation_link_requests` : compte les insertions par empreinte. */
function fakeLimiter() {
  const seen: string[] = []
  const query = async (text: string, values: unknown[]) => {
    if (text.startsWith("INSERT")) seen.push(String(values[0]))
    return { rows: text.startsWith("SELECT") ? [{ n: seen.filter((h) => h === values[0]).length }] : [] }
  }
  return { query, seen }
}

describe("L175 — liens de connexion : envois limités", () => {
  it("par adresse (quelle que soit la casse), puis par IP", async () => {
    const f = fakeLimiter()
    for (let i = 0; i < MAGIC_LINK_LIMITS.email.max; i++) expect(await allowMagicLink("x@exemple.fr", null, f.query)).toBe(true)
    expect(await allowMagicLink("X@Exemple.fr", null, f.query)).toBe(false)

    const g = fakeLimiter()
    for (let i = 0; i < MAGIC_LINK_LIMITS.ip.max; i++) expect(await allowMagicLink(`${i}@exemple.fr`, "1.2.3.4", g.query)).toBe(true)
    expect(await allowMagicLink("autre@exemple.fr", "1.2.3.4", g.query)).toBe(false)
    // Ni adresse ni IP en clair.
    expect(g.seen.join()).not.toMatch(/exemple|1\.2\.3\.4/)
  })
  it("base indisponible : aucun envoi", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const broken = async () => {
      throw new Error("relation absente")
    }
    expect(await allowMagicLink("x@exemple.fr", null, broken)).toBe(false)
    log.mockRestore()
  })
  it("la limite est appliquée dans le plugin (route publique comprise) et le jeton est haché", () => {
    const auth = read("lib/auth.ts")
    expect(auth).toMatch(/if \(!\(await allowMagicLink\(email, ip\)\)\) return/)
    expect(auth).toMatch(/storeToken: "hashed"/)
  })
})

describe("L175 — inscription avec une adresse déjà connue de la formation", () => {
  const u = { id: "u1", email: "x@exemple.fr" }
  it("compte sans mot de passe : lien pour le créer", async () => {
    const send = vi.fn(async () => {})
    await sendPasswordSetupIfNoPassword(u, send, async () => ({ rows: [] }))
    expect(send).toHaveBeenCalledWith("x@exemple.fr")
  })
  it("compte avec mot de passe : aucun e-mail", async () => {
    const send = vi.fn(async () => {})
    await sendPasswordSetupIfNoPassword(u, send, async () => ({ rows: [{}] }))
    expect(send).not.toHaveBeenCalled()
  })
  it("branché sur l'inscription Better Auth", () => {
    expect(read("lib/auth.ts")).toMatch(/onExistingUserSignUp/)
  })
  it("mot de passe réinitialisé : adresse marquée vérifiée, pour ce seul compte", async () => {
    const query = vi.fn(async () => ({ rows: [] }))
    await markEmailVerified("u1", query)
    expect(query).toHaveBeenCalledWith(expect.stringContaining(`WHERE id = $1`), ["u1"])
  })
  it("écriture impossible : pas d'erreur, la suite de la réinitialisation (sessions révoquées) a lieu", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    await expect(
      markEmailVerified("u1", async () => {
        throw new Error("base absente")
      }),
    ).resolves.toBeUndefined()
    log.mockRestore()
  })
})

describe("L175 — aucune promesse fausse", () => {
  it("une fonction absente de l'offre gratuite est annoncée comme payante", () => {
    const gated: Record<string, Parameters<typeof planFeature>[1]> = { "/admin/parametres?tab=reviews": "review_requests", "/admin/analyse": "business_stats" }
    for (const s of STEPS) {
      const key = s.daf && gated[s.daf.href]
      if (key && !planFeature("FREE", key)) expect(s.daf!.text, s.key).toContain("offre payante")
    }
  })
  it("« 90 jours » : les étapes de Lancer sont datées de J1 à J90, dans l'ordre", () => {
    const days = stepsOfPath("lancer").map((s) => s.jour!)
    expect(days[0]).toBe(1)
    expect(days.at(-1)).toBe(90)
    expect([...days].sort((a, b) => a - b)).toEqual(days)
  })
  it("Flow ne promet que les formules qu'il copie", () => {
    const hourly = { chargesCents: 1, revenuCents: 1, tauxBp: 0, heures: 1, resultCents: 4000 }
    const withFormula = buildFlowProposal({ formules: [{ nom: "a", contenu: "", prixCents: 1, dureeMin: 60 }], "taux-horaire": hourly }, new Set())!
    expect(withFormula.line).not.toMatch(/taux|déplacement/)
    expect(buildFlowProposal({ "taux-horaire": hourly }, new Set())!.line).not.toContain("reprendre")
  })
  it("aucune étape ne demande d'écrire sans champ ni carnet", () => {
    const withField = new Set(["statut", "obligations", "materiel", "formules", "page-reservation"])
    for (const s of STEPS) {
      if (s.outil.kind === "texte" && !withField.has(s.key) && /^(Écris|Note)/.test(s.outil.text)) expect(s.outil.text, s.key).toContain("carnet")
    }
  })
})

describe("L175 — écrans", () => {
  it("dossier coché quand l'étape est faite, même sans réponse", () => {
    const d = buildDossier({ statut: "micro" }, new Set(["materiel"]))
    expect(d.find((l) => l.id === "materiel")!.done).toBe(true)
    expect(d.find((l) => l.id === "statut")!.done).toBe(false)
  })
  it("badge seulement pour un parcours entièrement terminé", () => {
    expect(completedPaths(new Set(["statut"]))).toEqual([])
    expect(completedPaths(new Set(stepsOfPath("demarrer").map((s) => s.key)))).toEqual(["Démarrer"])
  })
  it("rubriques « Bientôt » visibles", () => {
    expect(COMING_SOON).toEqual(["Kit commercial", "Manuel technique", "Ce qui marche ailleurs"])
  })
  it("calculateurs : réponses rechargées, exemples non enregistrables, source du taux", () => {
    const c = read("components/formation/calculators.tsx")
    expect(c.match(/disabled=\{!touched/g)).toHaveLength(3)
    expect(c).toMatch(/answers\["taux-horaire"\]/)
    expect(c).toContain("entreprendre.service-public.gouv.fr/vosdroits/F36232")
  })
  it("réponse céramique validée côté serveur", () => {
    const ok = { productCents: 8000, minutes: 240, hourlyRateCents: 4000, totalCents: 24000 }
    expect(parseAnswer("ceramique", ok)).toEqual({ key: "ceramique", value: ok })
    expect(parseAnswer("ceramique", { ...ok, totalCents: -1 })).toBeNull()
  })
})
