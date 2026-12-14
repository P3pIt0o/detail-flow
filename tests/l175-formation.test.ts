import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CHECKLISTS, PATHS, STEPS, TOOLS, stepsOfPath, isKnownCheck } from "@/lib/formation/content"
import {
  buildDossier,
  homeHeadline,
  isPathUnlocked,
  nextStep,
  parseAnswer,
  parseCheck,
  parseFormationSignup,
  pathProgress,
} from "@/lib/formation/progress"
import { buildFlowProposal } from "@/lib/formation/flow-import"
import { formationSitemapEntries } from "@/lib/formation/seo"
import { buildPlusGroups } from "@/lib/admin/nav"

const read = (p: string) => readFileSync(p, "utf8")
const allText = () => JSON.stringify([STEPS, PATHS, TOOLS, CHECKLISTS])

describe("L175 — contenu", () => {
  it("13 étapes rédigées : 6 pour Démarrer, 7 pour Lancer, clés uniques", () => {
    expect(STEPS).toHaveLength(13)
    expect(stepsOfPath("demarrer")).toHaveLength(6)
    expect(stepsOfPath("lancer")).toHaveLength(7)
    expect(new Set(STEPS.map((s) => s.key)).size).toBe(13)
  })
  it("chaque étape a les rubriques du format, une méthode, un outil, une preuve et des cases", () => {
    for (const s of STEPS) {
      expect(s.title.length, s.key).toBeGreaterThan(3)
      expect(s.intro.length, s.key).toBeGreaterThan(20)
      expect(s.sauras.length, s.key).toBeGreaterThan(10)
      expect(s.probleme.length, s.key).toBeGreaterThan(20)
      expect(s.methode.length, s.key).toBeGreaterThanOrEqual(3)
      expect(s.outil, s.key).toBeTruthy()
      expect(s.preuve.length, s.key).toBeGreaterThan(10)
      expect(s.checks.length, s.key).toBeGreaterThanOrEqual(2)
      expect(new Set(s.checks.map((c) => c.key)).size, s.key).toBe(s.checks.length)
    }
  })
  it("jamais « chantier », aucun emoji, aucune mention d'IA ou d'outil interne", () => {
    const t = allText()
    expect(/chantier/i.test(t)).toBe(false)
    expect(/\p{Extended_Pictographic}/u.test(t)).toBe(false)
    expect(/\b(claude|chatgpt|intelligence artificielle|openai)\b/i.test(t)).toBe(false)
    expect(/\bIA\b/.test(t)).toBe(false)
  })
  it("liens légaux : uniquement des sites officiels en https", () => {
    const official = /^https:\/\/(entreprendre\.service-public\.gouv\.fr|www\.service-public\.gouv\.fr|www\.justice\.fr|economie\.gouv\.fr|www\.economie\.gouv\.fr|www\.cnil\.fr|www\.inrs\.fr|www\.impots\.gouv\.fr)\//
    for (const s of STEPS) for (const src of s.sources ?? []) expect(src.url, s.key).toMatch(official)
    // les étapes qui parlent de statut, d'assurance ou de prospection citent leur source
    for (const k of ["statut", "obligations", "taux-horaire", "clients-pros"]) {
      expect(STEPS.find((s) => s.key === k)!.sources?.length, k).toBeGreaterThan(0)
    }
  })
  it("« Le faire dans DetailFlow » seulement vers des fonctions existantes", () => {
    const known = new Set(["/admin/prestations", "/admin/mon-lien", "/admin/parametres?tab=reviews", "/admin/abonnements-clients", "/admin/cartes-cadeaux", "/admin/analyse", "/admin/factures", "/admin/flow/reglages"])
    for (const s of STEPS) if (s.daf) expect(known.has(s.daf.href), `${s.key} ${s.daf.href}`).toBe(true)
  })
  it("4 parcours ; 3 et 4 nommés sans étape rédigée", () => {
    expect(PATHS.map((p) => p.id)).toEqual(["demarrer", "lancer", "developper", "structurer"])
    expect(stepsOfPath("developper")).toHaveLength(0)
    expect(PATHS[2].upcoming!.length).toBeGreaterThan(0)
    expect(PATHS[3].upcoming!.length).toBeGreaterThan(0)
  })
  it("3 calculateurs et 3 checklists prêts ; les autres outils restent « Bientôt »", () => {
    expect(TOOLS.filter((t) => t.ready && t.kind === "calculateur")).toHaveLength(3)
    expect(TOOLS.filter((t) => t.ready && t.kind === "checklist")).toHaveLength(3)
    expect(TOOLS.filter((t) => !t.ready).length).toBeGreaterThan(0)
    expect(CHECKLISTS).toHaveLength(3)
  })
  it("le taux de cotisations par défaut cite sa source (service-public.gouv.fr)", () => {
    expect(read("lib/formation/calculators.ts")).toContain("service-public.gouv.fr/vosdroits/F36232")
  })
})

describe("L175 — déblocage séquentiel et prochaine étape", () => {
  it("seul le parcours 1 est ouvert au départ", () => {
    const none = new Set<string>()
    expect(isPathUnlocked("demarrer", none)).toBe(true)
    expect(isPathUnlocked("lancer", none)).toBe(false)
    expect(isPathUnlocked("developper", none)).toBe(false)
  })
  it("Lancer s'ouvre à la fin de Démarrer", () => {
    const part = new Set(stepsOfPath("demarrer").slice(0, 5).map((s) => s.key))
    expect(isPathUnlocked("lancer", part)).toBe(false)
    const all = new Set(stepsOfPath("demarrer").map((s) => s.key))
    expect(isPathUnlocked("lancer", all)).toBe(true)
    expect(nextStep(all)!.path).toBe("lancer")
  })
  it("un parcours sans étape rédigée reste fermé même si le précédent est fini", () => {
    const all = new Set(STEPS.map((s) => s.key))
    expect(isPathUnlocked("developper", all)).toBe(false)
    expect(nextStep(all)).toBeNull()
  })
  it("progression et titre d'accueil", () => {
    expect(pathProgress("demarrer", new Set([STEPS[0].key]))).toEqual({ done: 1, total: 6 })
    expect(homeHeadline(new Set())).toBe("Encore 6 étapes et tu peux prendre ton premier client")
    expect(homeHeadline(new Set(stepsOfPath("demarrer").slice(0, 5).map((s) => s.key)))).toBe("Encore 1 étape et tu peux prendre ton premier client")
    expect(homeHeadline(new Set(stepsOfPath("demarrer").map((s) => s.key)))).toContain("tout ce qu'il faut")
  })
})

describe("L175 — réponses : liste blanche", () => {
  it("clé hors liste refusée", () => {
    expect(parseAnswer("admin", "oui")).toBeNull()
    expect(parseAnswer("__proto__", {})).toBeNull()
    expect(parseAnswer("userId", "x")).toBeNull()
    expect(parseAnswer(42, "x")).toBeNull()
  })
  it("valeurs du mauvais type ou hors bornes refusées", () => {
    expect(parseAnswer("statut", "roi")).toBeNull()
    expect(parseAnswer("assurance", true)).toBeNull()
    expect(parseAnswer("materiel", "x".repeat(401))).toBeNull()
    expect(parseAnswer("taux-horaire", { chargesCents: -1, revenuCents: 1, heures: 1, resultCents: 1 })).toBeNull()
    expect(parseAnswer("taux-horaire", { chargesCents: 1.5, revenuCents: 1, heures: 1, resultCents: 1 })).toBeNull()
    expect(parseAnswer("formules", [])).toBeNull()
    expect(parseAnswer("formules", Array(4).fill({ nom: "a", contenu: "", prixCents: 1, dureeMin: 60 }))).toBeNull()
    expect(parseAnswer("formules", [{ nom: "a", contenu: "", prixCents: -5, dureeMin: 60 }])).toBeNull()
    expect(parseAnswer("deplacement", { zoneKm: -1, fraisCents: 0 })).toBeNull()
  })
  it("valeurs valides acceptées et nettoyées ; le taux de cotisations est borné", () => {
    expect(parseAnswer("statut", "micro")).toEqual({ key: "statut", value: "micro" })
    expect(parseAnswer("materiel", "  une   visseuse  ")).toEqual({ key: "materiel", value: "une visseuse" })
    const t = parseAnswer("taux-horaire", { chargesCents: 100, revenuCents: 200, tauxBp: 99_999, heures: 10, resultCents: 50 })!
    expect((t.value as { tauxBp: number }).tauxBp).toBe(9000)
    const f = parseAnswer("formules", [{ nom: " Essentiel ", contenu: "Lavage", prixCents: 5000, dureeMin: 90, extra: "x" }])!
    expect(f.value).toEqual([{ nom: "Essentiel", contenu: "Lavage", prixCents: 5000, dureeMin: 90 }])
  })
  it("cases : seulement celles du contenu", () => {
    expect(parseCheck("statut", "choisi")).toEqual({ stepKey: "statut", itemKey: "choisi" })
    expect(parseCheck("statut", "inconnue")).toBeNull()
    expect(parseCheck("etape-inconnue", "x")).toBeNull()
    expect(parseCheck("outil:etat-des-lieux", "plaque")).not.toBeNull()
    expect(parseCheck(undefined, "x")).toBeNull()
    expect(isKnownCheck("outil:nope", "x")).toBe(false)
  })
  it("dossier d'entreprise : une ligne par réponse, en pointillés (null) sinon, avec le numéro d'étape", () => {
    const empty = buildDossier({})
    expect(empty).toHaveLength(7)
    expect(empty.every((l) => l.value === null)).toBe(true)
    const filled = buildDossier({ statut: "micro", formules: [{ nom: "a", contenu: "", prixCents: 1, dureeMin: 60 }] })
    expect(filled.find((l) => l.id === "statut")!.value).toBe("Micro-entreprise")
    expect(filled.find((l) => l.id === "formules")!.value).toBe("1 formule")
    expect(filled.find((l) => l.id === "client")!.value).toBeNull()
  })
})

describe("L175 — inscription gratuite et Ticket", () => {
  const base = { email: " Jean@Exemple.FR ", firstName: "Jean", ticket: undefined }
  it("e-mail invalide ou prénom vide refusés", () => {
    expect(parseFormationSignup({ ...base, email: "x" })).toEqual({ ok: false, error: "email" })
    expect(parseFormationSignup({ ...base, firstName: "  " })).toEqual({ ok: false, error: "prenom" })
  })
  it("Ticket inscrit seulement si la case est cochée", () => {
    const off = parseFormationSignup(base)
    expect(off.ok && !off.robot && off.ticket).toEqual({ ok: false, error: "accord" })
    const on = parseFormationSignup({ ...base, ticket: "oui" })
    expect(on.ok && !on.robot && on.ticket.ok && on.ticket.contact).toMatchObject({ email: "jean@exemple.fr", consent: true })
    const other = parseFormationSignup({ ...base, ticket: "on" })
    expect(other.ok && !other.robot && other.ticket.ok).toBe(false)
  })
  it("champ piège rempli : rien n'est fait", () => {
    expect(parseFormationSignup({ ...base, trap: "x", ticket: "oui" })).toEqual({ ok: true, robot: true })
  })
})

describe("L175 — Plus › Formation et référencement", () => {
  const plus = (o = {}) => buildPlusGroups({ intent: null, customSiteKey: null, ...o })
  it("Formation présente pour un compte DetailFlow (sans droit de plan à vérifier)", () => {
    const items = plus().flatMap((g) => g.items)
    expect(items.some((i) => i.href === "/admin/formation" && i.label === "Formation")).toBe(true)
  })
  it("aucune vérification de plan dans le module", () => {
    for (const f of ["lib/formation/store.ts", "lib/formation/flow-import.ts", "app/marketing/formation/actions.ts"]) {
      expect(read(f)).not.toMatch(/canUseFeature|PLAN_MATRIX|canCreateWithinLimit/)
    }
  })
  it("plan du site : accueil + une page par étape", () => {
    const entries = formationSitemapEntries("https://detailflow.fr/")
    expect(entries).toHaveLength(1 + STEPS.length)
    expect(entries[0].url).toBe("https://detailflow.fr/formation")
  })
})

describe("L175 — reprise par Flow (proposition)", () => {
  const formule = { nom: "Essentiel", contenu: "Lavage", prixCents: 5000, dureeMin: 90 }
  it("rien à proposer sans réponse ni étape faite", () => {
    expect(buildFlowProposal({}, new Set())).toBeNull()
  })
  it("propose formules, taux horaire et frais ; une seule ligne « Flow · … »", () => {
    const p = buildFlowProposal(
      { formules: [formule], "taux-horaire": { chargesCents: 1, revenuCents: 1, tauxBp: 0, heures: 1, resultCents: 4000 }, deplacement: { zoneKm: 10, fraisCents: 1500 } },
      new Set(["statut"]),
    )!
    expect(p.services).toHaveLength(1)
    expect(p.hourlyRateCents).toBe(4000)
    expect(p.travelFeeCents).toBe(1500)
    expect(p.line.startsWith("Flow · ")).toBe(true)
    expect(p.line).toContain("Rien ne change sans ton accord")
    expect(p.resume!.n).toBe(2)
  })
})
