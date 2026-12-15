import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (p: string) => readFileSync(p, "utf8")

/**
 * L175 — isolation des données de formation et accès du compte « formation ».
 * Ces tests lisent le code (aucune base requise) ; les scénarios avec deux vrais utilisateurs
 * sont à rejouer en BDD par le développeur (`dfguard.mjs check L175`).
 */
describe("L175 — le store filtre toujours par utilisateur de la session", () => {
  const store = read("lib/formation/store.ts")
  it("toute lecture, suppression ou mise à jour filtre `userId`", () => {
    const stmts = store.match(/db\s*\.\s*(select|delete)[\s\S]*?(?=\n\s*\n|\n}\n)/g) ?? []
    expect(stmts.length).toBeGreaterThanOrEqual(5)
    for (const s of stmts) expect(s, s.slice(0, 80)).toMatch(/userId/)
  })
  it("chaque fonction prend `userId` en premier argument et le met dans les insertions", () => {
    expect(store.match(/export async function \w+\(userId: string/g)?.length).toBe(8)
    expect(store).toMatch(/insert\(formationProgress\)\.values\(\{ userId/)
    expect(store).toMatch(/insert\(formationChecks\)\.values\(\{ userId/)
    expect(store).toMatch(/insert\(formationAnswers\)[\s\S]*?\.values\(\{ userId/)
  })
  it("le store ne touche aucune table d'entreprise", () => {
    expect(store).not.toMatch(/companies|companyMembers|services/)
  })
})

describe("L175 — les actions ne prennent jamais l'identité du navigateur", () => {
  const actions = read("app/marketing/formation/actions.ts")
  it("aucun userId / companyId lu dans un formulaire ou un argument", () => {
    expect(actions).not.toMatch(/formData\.get\("(userId|user|companyId|company|entreprise)"\)/)
    expect(actions).not.toMatch(/\((?:[^)]*\b)(userId|companyId)\s*:/)
  })
  it("chaque action de données relit l'utilisateur dans la session serveur", () => {
    for (const fn of ["toggleCheckAction", "saveAnswerAction", "completeStepAction", "reopenStepAction", "confirmFlowImportAction"]) {
      const body = actions.slice(actions.indexOf(`function ${fn}`))
      expect(body.slice(0, 400), fn).toMatch(/getFormationUser\(\)/)
    }
  })
  it("la reprise par Flow prend l'entreprise dans requireCompanyMember", () => {
    expect(actions).toMatch(/requireCompanyMember\(\)/)
    expect(actions).toMatch(/confirmFlowImport\(u\.id, ctx\.tenant\.id\)/)
  })
  it("la redirection après une étape reste dans /formation", () => {
    expect(actions).toMatch(/\^\\\/formation/)
  })
  it("la session formation vient de Better Auth côté serveur", () => {
    const s = read("lib/formation/session.ts")
    expect(s).toMatch(/auth\.api\.getSession/)
    expect(s).toMatch(/server-only/)
  })
})

describe("L175 — reprise par Flow : seulement vers l'entreprise du même utilisateur", () => {
  const f = read("lib/formation/flow-import.ts")
  it("l'appartenance est relue en base (même pour un super-admin) avant toute lecture ou copie", () => {
    expect(f).toMatch(/companyMembers\.userId, userId/)
    expect(f).toMatch(/companyMembers\.companyId, companyId/)
    const confirm = f.slice(f.indexOf("export async function confirmFlowImport"))
    expect(confirm.slice(0, 300)).toMatch(/isMemberOfCompany\(userId, companyId\)/)
    const load = f.slice(f.indexOf("export async function loadFlowProposal"))
    expect(load.slice(0, 300)).toMatch(/isMemberOfCompany\(userId, companyId\)/)
  })
  it("les réponses sont relues en base pour CET utilisateur, jamais reçues en argument", () => {
    const confirm = f.slice(f.indexOf("export async function confirmFlowImport"))
    expect(confirm).toMatch(/getAnswers\(userId\)/)
    expect(confirm).not.toMatch(/answers:\s*Answers/)
  })
  it("prestations créées masquées, une seule reprise par utilisateur et entreprise", () => {
    expect(f).toMatch(/visible: false/)
    expect(f).toMatch(/hasImported\(userId, companyId\)/)
  })
  it("l'accueil mène à la proposition, avec l'entreprise de la session et sans rien écrire", () => {
    const home = read("app/marketing/formation/page.tsx")
    expect(home).toMatch(/href="\/formation\/reprise"/)
    expect(home).toMatch(/await getCompanyMemberContext\(\)/)
    expect(home).toMatch(/loadFlowProposal\(user\.id, ctx\.tenant\.id\)/)
    // Une entreprise archivée ne doit pas mettre la page en 404.
    expect(home).not.toMatch(/requireCompanyMember/)
    expect(home).not.toMatch(/confirmFlowImport/)
  })
  it("aucune écriture sans confirmation : la page ne fait que lire, l'écriture est une action explicite", () => {
    const page = read("app/marketing/formation/reprise/page.tsx")
    expect(page).not.toMatch(/confirmFlowImport\(/)
    expect(page).toMatch(/action=\{confirmFlowImportAction\}/)
  })
})

describe("L175 — compte formation : aucun accès aux entreprises", () => {
  it("le lien par e-mail ne crée aucune appartenance ni aucun super-admin", () => {
    const auth = read("lib/auth.ts")
    expect(auth).toMatch(/magicLink\(/)
    expect(auth).not.toMatch(/companyMembers|superAdmin/)
    // 15 minutes, usage unique (consommé par Better Auth)
    expect(auth).toMatch(/MAGIC_LINK_TTL_SECONDS = 60 \* 15/)
    expect(auth).not.toMatch(/disableSignUp:\s*true/)
  })
  it("le garde admin existant renvoie un utilisateur sans appartenance hors de /admin et /super-admin", () => {
    const admin = read("lib/admin.ts")
    expect(admin).toMatch(/if \(!hasMembership\) redirect\("\/admin\/creer-mon-espace"\)/)
    expect(admin).toMatch(/if \(superAdmin\) redirect\("\/super-admin"\)/)
    const superAdmin = admin.slice(admin.indexOf("export async function requireSuperAdmin"))
    expect(superAdmin).toMatch(/superAdmin|isSuperAdmin/)
  })
  it("les pages privées de la formation redirigent vers la connexion sans session", () => {
    for (const p of ["parcours/page.tsx", "outils/page.tsx", "outils/[id]/page.tsx", "bibliotheque/page.tsx", "reprise/page.tsx"]) {
      expect(read(`app/marketing/formation/${p}`), p).toMatch(/redirect\("\/formation\/connexion"\)/)
    }
  })
  it("la version publique d'une étape n'affiche ni méthode ni outil", () => {
    const page = read("app/marketing/formation/etape/[key]/page.tsx")
    const publicBranch = page.slice(page.indexOf("if (!user)"), page.indexOf("const [done, answers, checks]"))
    expect(publicBranch).not.toMatch(/step\.(methode|outil|checks|probleme|preuve|sauras|sources|daf)/)
    expect(publicBranch).toMatch(/step\.intro/)
  })
  it("migration additive et idempotente, sans DROP ni RENAME", () => {
    const sql = read("scripts/l175-formation-migration.sql")
    expect(sql).not.toMatch(/\b(DROP|RENAME|ALTER\s+COLUMN)\b/i)
    const creates = sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)/g) ?? []
    expect(creates.length).toBeGreaterThan(0)
    expect(sql.match(/IF NOT EXISTS/g)?.length).toBe(creates.length)
    expect(sql).toMatch(/ON DELETE CASCADE/)
  })
})
