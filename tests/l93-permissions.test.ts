import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import {
  ALL_ROLES,
  CAPABILITIES,
  EMPLOYEE_OPEN_FILES,
  INVITABLE_ROLE,
  MANAGER_ROLES,
  can,
  canManageTeam,
} from "@/lib/team/permissions"
import { PLAN_MATRIX, buildPlanMatrix } from "@/lib/licensing/registry"
import { LICENSE_PLANS } from "@/lib/licensing/types"

const EMPLOYEE_OK = ["calendar", "bookings", "visit_photos", "clients_read", "dashboard_light", "blog_drafts"]

describe("L93 — table des droits", () => {
  it("le Collaborateur n'a que les droits listés ; tout le reste est refusé", () => {
    for (const c of CAPABILITIES) expect(can("EMPLOYEE", c), c).toBe(EMPLOYEE_OK.includes(c))
  })

  it("OWNER et ADMIN ont toutes les capacités", () => {
    for (const r of ["OWNER", "ADMIN"]) for (const c of CAPABILITIES) expect(can(r, c)).toBe(true)
  })

  it("rôle inconnu, vide ou absent = refus", () => {
    for (const r of ["STAGIAIRE", "", null, undefined, "owner"]) for (const c of CAPABILITIES) expect(can(r, c)).toBe(false)
  })

  it("seuls les gérants gèrent l'équipe ; l'invitation ne crée que des Collaborateurs", () => {
    expect(canManageTeam("OWNER")).toBe(true)
    expect(canManageTeam("ADMIN")).toBe(true)
    expect(canManageTeam("EMPLOYEE")).toBe(false)
    expect(INVITABLE_ROLE).toBe("EMPLOYEE")
    expect(MANAGER_ROLES).not.toContain("EMPLOYEE")
    expect(ALL_ROLES).toContain("EMPLOYEE")
  })
})

describe("L93 — licence team_members", () => {
  it("offre unique : PRO, BUSINESS, ENTERPRISE, FOUNDER ; ancien mode : ENTERPRISE et FOUNDER (L138)", () => {
    const expected = { true: ["PRO", "BUSINESS", "ENTERPRISE", "FOUNDER"], false: ["ENTERPRISE", "FOUNDER"] }
    for (const single of [true, false]) {
      const m = buildPlanMatrix(single)
      for (const p of LICENSE_PLANS) expect(m[p].features.team_members, `${p} single=${single}`).toBe(expected[`${single}`].includes(p))
    }
    expect(PLAN_MATRIX.FREE.features.team_members).toBe(false)
  })

  it("maxTeamMembers inchangé (ENTERPRISE = 3)", () => {
    expect(PLAN_MATRIX.ENTERPRISE.limits.maxTeamMembers).toBe(3)
  })
})

/* ------------------------- contrat : ALL_ROLES ------------------------- */

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === ".next") continue
    const full = path.join(dir, e)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(e)) out.push(full)
  }
  return out
}

describe("L93 — contrat : seuls les fichiers de la liste blanche passent ALL_ROLES", () => {
  const root = process.cwd()
  const files = ["app", "lib", "components"].flatMap((d) => walk(path.join(root, d)))
  const callers = files
    .map((f) => path.relative(root, f))
    .filter((f) => f !== "lib/team/permissions.ts" && f !== "lib/admin.ts")
    .filter((f) => /\(\s*ALL_ROLES\s*\)/.test(readFileSync(path.join(root, f), "utf8")))

  it("au moins un appelant (le test voit le code)", () => {
    expect(callers.length).toBeGreaterThan(5)
  })

  it("aucun appelant hors liste blanche", () => {
    const allowed = (f: string) => EMPLOYEE_OPEN_FILES.some((a) => (a.endsWith("/") ? f.startsWith(a) : f === a))
    expect(callers.filter((f) => !allowed(f))).toEqual([])
  })

  it("les entrées de la liste blanche existent", () => {
    for (const a of EMPLOYEE_OPEN_FILES) {
      const p = path.join(root, a)
      expect(() => statSync(p), a).not.toThrow()
    }
  })

  it("les écrans interdits au Collaborateur ne passent jamais ALL_ROLES", () => {
    const forbidden = ["parametres", "abonnement", "factures", "analyse", "export", "offres", "campagnes", "cartes-cadeaux", "leads", "prestations", "produits", "equipe"]
    for (const f of callers) for (const x of forbidden) expect(f.includes(`(dashboard)/${x}/`), f).toBe(false)
  })

  it("la liste « à relancer » exige un gérant", () => {
    const src = readFileSync(path.join(root, "app/admin/(dashboard)/clients/page.tsx"), "utf8")
    expect(src).toContain("if (lapsedOnly) await requireCompanyMember()")
  })

  it("les actions d'équipe exigent un gérant (aucun ALL_ROLES)", () => {
    const src = readFileSync(path.join(root, "app/admin/(dashboard)/equipe/actions.ts"), "utf8")
    expect(src).not.toMatch(/ALL_ROLES/)
    expect(src).toMatch(/canManageTeam/)
    expect(src).toMatch(/team_members/)
  })
})
