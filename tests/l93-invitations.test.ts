import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"

/** L93 — invitations (base simulée : les cas BDD réels sont à lancer par le développeur). */
const s = vi.hoisted(() => ({
  selects: [] as unknown[][],
  updateRows: [] as unknown[],
  deleteRows: [] as unknown[],
  inserted: [] as Record<string, unknown>[],
  feature: true,
  allowed: true,
  counts: [] as number[],
  pushRemoved: [] as [number, string][],
  txInserted: [] as Record<string, unknown>[],
  txSelects: [] as unknown[][],
  wheres: [] as unknown[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async () => s.feature,
  canCreateWithinLimit: async (_c: number, _k: string, n: number) => {
    s.counts.push(n)
    return s.allowed
  },
}))
vi.mock("@/lib/push/store", () => ({
  removeUserSubscriptions: async (c: number, u: string) => void s.pushRemoved.push([c, u]),
}))
vi.mock("@/lib/db", () => {
  const sel = () => {
    const c: Record<string, unknown> = {}
    for (const m of ["from", "innerJoin", "where", "orderBy"]) c[m] = () => c
    const next = () => Promise.resolve(s.selects.shift() ?? [])
    c.limit = next
    c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => next().then(res, rej)
    return c
  }
  const upd = () => {
    const c: Record<string, unknown> = {}
    c.set = () => c
    c.where = () => c
    c.returning = async () => s.updateRows
    return c
  }
  const tx = {
    update: upd,
    select: () => {
      const c: Record<string, unknown> = {}
      for (const m of ["from", "where", "for"]) c[m] = () => c
      c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(s.txSelects.shift() ?? []).then(res, rej)
      return c
    },
    insert: () => ({ values: (v: Record<string, unknown>) => (s.txInserted.push(v), { onConflictDoNothing: async () => {} }) }),
  }
  return {
    db: {
      select: sel,
      insert: () => ({ values: async (v: Record<string, unknown>) => void s.inserted.push(v) }),
      delete: () => ({ where: (w: unknown) => (s.wheres.push(w), { returning: async () => s.deleteRows }) }),
      transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  }
})

import { acceptInvitation, cancelInvitation, createInvitation, hashToken, removeMember } from "@/lib/team/invitations"

beforeEach(() => {
  Object.assign(s, {
    selects: [],
    updateRows: [],
    deleteRows: [],
    inserted: [],
    feature: true,
    allowed: true,
    counts: [],
    pushRemoved: [],
    txInserted: [],
    txSelects: [],
    wheres: [],
  })
})

const invite = (email = "Jean@Exemple.fr") => createInvitation({ companyId: 7, invitedBy: "owner", email })
/** File de select : membres (count), invitations en attente (count), déjà membre, doublon. */
const happy = () => (s.selects = [[{ n: 1 }], [{ n: 0 }], [], []])

describe("L93 — créer une invitation", () => {
  it("stocke uniquement le hash SHA-256 du jeton, e-mail normalisé, rôle EMPLOYEE, validité 7 jours", async () => {
    happy()
    const r = await invite()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = s.inserted[0]
    expect(row.tokenHash).toBe(hashToken(r.token))
    expect(JSON.stringify(row)).not.toContain(r.token)
    expect(row.email).toBe("jean@exemple.fr")
    expect(row.role).toBe("EMPLOYEE")
    const ms = (row.expiresAt as Date).getTime() - Date.now()
    expect(ms).toBeGreaterThan(6.9 * 86400_000)
    expect(ms).toBeLessThanOrEqual(7 * 86400_000)
    expect(r.token.length).toBeGreaterThanOrEqual(43) // 32 octets en base64url
  })

  it("compte membres + invitations en attente pour la limite", async () => {
    s.selects = [[{ n: 2 }], [{ n: 1 }], [], []]
    await invite()
    expect(s.counts).toEqual([3])
  })

  it("limite maxTeamMembers atteinte : refus, rien d'écrit", async () => {
    happy()
    s.allowed = false
    const r = await invite()
    expect(r).toMatchObject({ ok: false })
    expect(s.inserted).toHaveLength(0)
  })

  it("feature team_members absente (plan sans le droit) : refus côté serveur", async () => {
    happy()
    s.feature = false
    const r = await invite()
    expect(r).toMatchObject({ ok: false })
    expect(s.inserted).toHaveLength(0)
  })

  it("déjà membre / invitation déjà en attente : refus", async () => {
    s.selects = [[{ n: 1 }], [{ n: 0 }], [{ id: 1 }]]
    expect(await invite()).toMatchObject({ ok: false })
    s.selects = [[{ n: 1 }], [{ n: 0 }], [], [{ id: 9 }]]
    expect(await invite()).toMatchObject({ ok: false })
    expect(s.inserted).toHaveLength(0)
  })

  it("e-mail invalide : refus avant toute lecture", async () => {
    expect(await invite("pas-un-email")).toMatchObject({ ok: false })
    expect(s.inserted).toHaveLength(0)
  })
})

describe("L93 — accepter une invitation", () => {
  const acct = { id: "u2", email: "Jean@Exemple.fr", emailVerified: true }

  it("jeton valide : une ligne consommée → membre EMPLOYEE du tenant de l'invitation", async () => {
    s.updateRows = [{ companyId: 7 }]
    expect(await acceptInvitation("tok", acct)).toEqual({ ok: true, companyId: 7 })
    expect(s.txInserted).toEqual([{ companyId: 7, userId: "u2", role: "EMPLOYEE" }])
  })

  it("jeton inconnu / expiré / déjà utilisé / autre e-mail (aucune ligne renvoyée) : refus, aucun membre créé", async () => {
    s.updateRows = []
    expect(await acceptInvitation("tok", acct)).toMatchObject({ ok: false })
    expect(s.txInserted).toHaveLength(0)
  })

  it("deux acceptations simultanées : seule la première obtient la ligne", async () => {
    let first = true
    Object.defineProperty(s, "updateRows", { get: () => (first ? ((first = false), [{ companyId: 7 }]) : []), configurable: true })
    const [a, b] = await Promise.all([acceptInvitation("tok", acct), acceptInvitation("tok", acct)])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
    expect(s.txInserted).toHaveLength(1)
    Object.defineProperty(s, "updateRows", { value: [], writable: true, configurable: true })
  })

  /** File de la transaction : verrou entreprise, appartenances du compte, nombre de membres. */
  const tx = (memberships: unknown[] = [], members = 1) => {
    s.updateRows = [{ companyId: 7 }]
    s.txSelects = [[{ id: 7 }], memberships, [{ n: members }]]
  }

  it("compte déjà membre d'une autre entreprise : refus clair, aucun membre créé", async () => {
    tx([{ companyId: 9 }])
    expect(await acceptInvitation("tok", acct)).toMatchObject({ ok: false, code: "autre" })
    expect(s.txInserted).toHaveLength(0)
  })

  it("droit perdu entre l'invitation et l'acceptation : refus", async () => {
    tx()
    s.feature = false
    expect(await acceptInvitation("tok", acct)).toMatchObject({ ok: false, code: "droit" })
    expect(s.txInserted).toHaveLength(0)
  })

  it("limite revérifiée à l'acceptation (membres actuels)", async () => {
    tx([], 3)
    s.allowed = false
    expect(await acceptInvitation("tok", acct)).toMatchObject({ ok: false, code: "limite" })
    expect(s.counts).toEqual([3])
    expect(s.txInserted).toHaveLength(0)
  })

  it("e-mail du compte non vérifié : refus sans toucher au jeton", async () => {
    s.updateRows = [{ companyId: 7 }]
    expect(await acceptInvitation("tok", { ...acct, emailVerified: false })).toMatchObject({ ok: false })
    expect(s.txInserted).toHaveLength(0)
  })

  it("la consommation est atomique et contrôle expiration, usage et e-mail dans le même UPDATE", () => {
    const src = readFileSync("lib/team/invitations.ts", "utf8")
    const block = src.slice(src.indexOf("export async function acceptInvitation"))
    expect(block).toMatch(/\.update\(teamInvitations\)/)
    for (const cond of ["isNull(teamInvitations.usedAt)", "gt(teamInvitations.expiresAt", "eq(teamInvitations.email", "eq(teamInvitations.tokenHash"]) {
      expect(block).toContain(cond)
    }
    expect(block).toMatch(/\.returning\(/)
    expect(block).toMatch(/db\.transaction/)
  })
})

describe("L93 — annuler / retirer (filtre tenant)", () => {
  it("annulation : filtre companyId et usedAt dans la requête", () => {
    const src = readFileSync("lib/team/invitations.ts", "utf8")
    const block = src.slice(src.indexOf("export async function cancelInvitation"), src.indexOf("export async function removeMember"))
    expect(block).toContain("eq(teamInvitations.companyId, companyId)")
  })

  it("invitation d'un autre tenant (aucune ligne supprimée) : refus", async () => {
    s.deleteRows = []
    expect(await cancelInvitation(7, 999)).toMatchObject({ ok: false })
  })

  it("retrait : filtre companyId + rôle EMPLOYEE (le propriétaire n'est jamais retirable) et notifications coupées", async () => {
    const src = readFileSync("lib/team/invitations.ts", "utf8")
    const block = src.slice(src.indexOf("export async function removeMember"), src.indexOf("export async function acceptInvitation"))
    expect(block).toContain("eq(companyMembers.companyId, companyId)")
    expect(block).toContain('eq(companyMembers.role, "EMPLOYEE")')
    s.deleteRows = [{ id: 1 }]
    expect(await removeMember(7, "u2")).toEqual({ ok: true })
    expect(s.pushRemoved).toEqual([[7, "u2"]])
  })

  it("tenant B visant les données du tenant A : la requête envoyée reste bornée au companyId de B", async () => {
    await cancelInvitation(8, 999)
    await removeMember(8, "u-de-A")
    const [cancel, remove] = s.wheres.map((w) => new PgDialect().sqlToQuery(w as SQL))
    expect(cancel.sql).toMatch(/"companyId" = \$2 and "team_invitations"\."usedAt" is null/)
    expect(cancel.params).toEqual([999, 8])
    expect(remove.sql).toMatch(/"companyId" = \$1 and .*"userId" = \$2 and .*"role" = \$3/)
    expect(remove.params).toEqual([8, "u-de-A", "EMPLOYEE"])
  })

  it("retrait d'un OWNER / membre d'un autre tenant (aucune ligne supprimée) : refus, notifications intactes", async () => {
    s.deleteRows = []
    expect(await removeMember(7, "owner")).toMatchObject({ ok: false })
    expect(s.pushRemoved).toHaveLength(0)
  })
})

describe("L93 — actions de l'écran Équipe", () => {
  it("companyId jamais lu du formulaire ; garde gérant ; droit revérifié", () => {
    const src = readFileSync("app/admin/(dashboard)/equipe/actions.ts", "utf8")
    expect(src).not.toMatch(/get\("companyId"\)/)
    expect(src).toMatch(/requireCompanyMember\(\)/)
    expect(src).toMatch(/canUseFeature\(ctx\.tenant\.id, "team_members"\)/)
  })
})
