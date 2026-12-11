import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L127 — le VRAI `store.ts` face à une fausse base à deux entreprises qui évalue les conditions :
 * retirer un filtre `companyId` fait échouer ces tests. Tenant B ne voit, n'annule, ne relance
 * ni ne déconnecte rien chez A.
 */
vi.mock("server-only", () => ({}))

type Row = Record<string, unknown>
type Cond = (row: Row) => boolean

const h = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, fail: null as unknown, nextId: 100 }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string[]) => ({ __t: name, ...Object.fromEntries(cols.map((c) => [c, c])) })
  return {
    socialAccounts: table("accounts", [
      "id", "companyId", "provider", "providerUserId", "username", "tokenCiphertext", "expiresAt", "lastRefreshAt", "autoPublish",
    ]),
    flowSocialPosts: table("posts", [
      "id", "companyId", "status", "caption", "format", "mediaPaths", "scheduledAt", "attempts", "publishedAt",
      "lastErrorCode", "nextAttemptAt", "lockedAt", "createdAt",
    ]),
    bookings: table("bookings", ["id", "companyId", "status"]),
    bookingItems: table("items", ["id", "bookingId", "serviceName"]),
  }
})

vi.mock("drizzle-orm", () => {
  const cmp = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number))
  return {
    eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
    // SQL : NULL <> v n'est pas vrai (d'où le `or(isNull, ne)` côté code)
    ne: (c: string, v: unknown): Cond => (r) => r[c] != null && r[c] !== v,
    gt: (c: string, v: unknown): Cond => (r) => r[c] != null && cmp(r[c]) > cmp(v),
    lte: (c: string, v: unknown): Cond => (r) => r[c] != null && cmp(r[c]) <= cmp(v),
    isNull: (c: string): Cond => (r) => r[c] == null,
    and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
    or: (...cs: Cond[]): Cond => (r) => cs.some((c) => c(r)),
    asc: (c: string) => c,
    desc: (c: string) => c,
  }
})

vi.mock("@/lib/db", () => {
  type T = { __t: string }
  const rowsOf = (t: T) => {
    if (h.fail) throw h.fail
    return h.tables[t.__t]
  }
  const project = (fields: Record<string, string> | undefined, r: Row) =>
    fields ? Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]])) : { ...r }
  const db = {
    select: (fields?: Record<string, string>) => ({
      from: (t: T) => {
        let cond: Cond = () => true
        let lim = Infinity
        const q = {
          where: (c: Cond) => ((cond = c), q),
          orderBy: () => q,
          limit: (n: number) => ((lim = n), q),
          then: (res: (v: Row[]) => unknown, rej: (e: unknown) => unknown) => {
            try {
              return Promise.resolve(rowsOf(t).filter(cond).slice(0, lim).map((r) => project(fields, r))).then(res, rej)
            } catch (e) {
              return Promise.reject(e).then(res, rej)
            }
          },
        }
        return q
      },
    }),
    insert: (t: T) => ({
      values: (v: Row) => {
        const row = { id: h.nextId++, ...v }
        return {
          onConflictDoUpdate: async ({ set }: { set: Row }) => {
            const existing = rowsOf(t).find((r) => r.companyId === v.companyId && r.provider === v.provider)
            if (existing) Object.assign(existing, set)
            else rowsOf(t).push(row)
          },
          returning: async () => {
            rowsOf(t).push(row)
            return [{ id: row.id }]
          },
        }
      },
    }),
    update: (t: T) => ({
      set: (v: Row) => ({
        where: (c: Cond) => {
          const run = () => {
            const hit = rowsOf(t).filter(c)
            hit.forEach((r) => Object.assign(r, v))
            return hit
          }
          return {
            returning: async () => run().map((r) => ({ id: r.id })),
            then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
              try {
                run()
                return Promise.resolve(undefined).then(res, rej)
              } catch (e) {
                return Promise.reject(e).then(res, rej)
              }
            },
          }
        },
      }),
    }),
    delete: (t: T) => ({
      where: async (c: Cond) => {
        h.tables[t.__t] = rowsOf(t).filter((r) => !c(r))
      },
    }),
  }
  return { db }
})

import {
  cancelPost,
  claimPost,
  disconnectAccount,
  failStuckPosts,
  findAccountsExpiringBefore,
  findActivePostWithMedia,
  findDuePosts,
  getAccount,
  getCompletedVisit,
  getPost,
  listPosts,
  markFailed,
  retryPost,
  saveAccount,
  setAutoPublish,
} from "@/lib/flow/social/store"

const NOW = new Date("2026-11-29T17:30:00Z")
const post = (id: number, companyId: number, status: string, over: Row = {}) => ({
  id,
  companyId,
  status,
  caption: `Post ${id}`,
  format: "portrait",
  mediaPaths: [`flow-social/company-${companyId}-${id}.jpg`],
  scheduledAt: new Date(NOW.getTime() - 60000),
  attempts: 0,
  publishedAt: null,
  lastErrorCode: null,
  nextAttemptAt: null,
  lockedAt: null,
  createdAt: NOW,
  ...over,
})
const postOf = (id: number) => h.tables.posts.find((p) => p.id === id)!

beforeEach(() => {
  h.fail = null
  h.tables = {
    accounts: [
      { id: 1, companyId: 1, provider: "instagram", providerUserId: "ig-a", username: "a", tokenCiphertext: "x", expiresAt: new Date(NOW.getTime() + 3 * 86400000), lastRefreshAt: null, autoPublish: false },
      { id: 2, companyId: 2, provider: "instagram", providerUserId: "ig-b", username: "b", tokenCiphertext: "y", expiresAt: new Date(NOW.getTime() - 1), lastRefreshAt: null, autoPublish: false },
    ],
    posts: [post(11, 1, "scheduled"), post(12, 1, "failed"), post(21, 2, "scheduled"), post(22, 2, "failed")],
    bookings: [
      { id: 501, companyId: 1, status: "completed" },
      { id: 502, companyId: 1, status: "confirmed" },
      { id: 601, companyId: 2, status: "completed" },
    ],
    items: [{ id: 1, bookingId: 501, serviceName: "Formule A" }, { id: 2, bookingId: 601, serviceName: "Formule B" }],
  }
})

describe("L127 — store réel : isolation tenant A / B", () => {
  it("chacun ne voit que son compte et ses publications", async () => {
    expect((await getAccount(2))?.username).toBe("b")
    expect((await listPosts(2)).map((p) => p.id).sort()).toEqual([21, 22])
    expect(await getPost(2, 11)).toBeNull()
  })

  it("B n'annule pas, ne relance pas, ne réserve pas une publication de A", async () => {
    expect(await cancelPost(2, 11)).toBe(false)
    expect(await retryPost(2, 12, NOW)).toBe(false)
    expect(await claimPost(2, 11, NOW)).toBe(false)
    await markFailed(2, 11, 1, "rejected")
    expect(postOf(11).status).toBe("scheduled")
    expect(postOf(12).status).toBe("failed")
  })

  it("A annule et relance les siennes", async () => {
    expect(await cancelPost(1, 11)).toBe(true)
    expect(postOf(11).status).toBe("cancelled")
    expect(await retryPost(1, 12, NOW)).toBe(true)
    expect(postOf(12)).toMatchObject({ status: "scheduled", attempts: 0, lastErrorCode: null })
  })

  it("« Réessayer » refusé pour une issue inconnue (check_instagram) : jamais renvoyée (anti-doublon)", async () => {
    h.tables.posts.push(post(13, 1, "failed", { lastErrorCode: "check_instagram", attempts: 1 }))
    h.tables.posts.push(post(14, 1, "failed", { lastErrorCode: "unavailable", attempts: 3 }))
    expect(await retryPost(1, 13, NOW)).toBe(false)
    expect(postOf(13)).toMatchObject({ status: "failed", lastErrorCode: "check_instagram", attempts: 1 })
    expect(await retryPost(1, 14, NOW)).toBe(true)
    expect(postOf(14)).toMatchObject({ status: "scheduled", attempts: 0 })
  })

  it("anti-doublon à la création : mêmes photos en attente ou en cours chez CETTE entreprise seulement", async () => {
    expect(await findActivePostWithMedia(1, ["flow-social/company-1-11.jpg"])).toBe(11)
    postOf(11).status = "publishing"
    expect(await findActivePostWithMedia(1, ["flow-social/company-1-11.jpg"])).toBe(11)
    postOf(11).status = "published"
    expect(await findActivePostWithMedia(1, ["flow-social/company-1-11.jpg"])).toBeNull()
    // photos de A cherchées depuis B : rien (pas de fuite d'information)
    expect(await findActivePostWithMedia(2, ["flow-social/company-1-11.jpg"])).toBeNull()
    expect(await findActivePostWithMedia(1, ["flow-social/company-1-11.jpg", "flow-social/company-1-x.jpg"])).toBeNull()
  })

  it("réservation : une seule fois (pas de double publication)", async () => {
    expect(await claimPost(1, 11, NOW)).toBe(true)
    expect(await claimPost(1, 11, NOW)).toBe(false)
    expect(postOf(11).status).toBe("publishing")
  })

  it("B ne change pas le réglage de A ; déconnecter B laisse A intact", async () => {
    expect(await setAutoPublish(2, true)).toBe(true)
    expect(h.tables.accounts.find((a) => a.companyId === 1)?.autoPublish).toBe(false)
    await disconnectAccount(2)
    expect(await getAccount(2)).toBeNull()
    expect(await getAccount(1)).not.toBeNull()
    expect(postOf(21).status).toBe("cancelled")
    expect(postOf(11).status).toBe("scheduled")
  })

  it("reconnexion de A : met à jour SON compte seulement", async () => {
    await saveAccount({
      companyId: 1, providerUserId: "ig-a2", username: "a2", tokenCiphertext: "z", expiresAt: NOW, connectedByUserId: "u1", now: NOW,
    })
    expect((await getAccount(1))?.username).toBe("a2")
    expect((await getAccount(2))?.username).toBe("b")
    expect(h.tables.accounts).toHaveLength(2)
  })

  it("visite d'une autre entreprise ou non terminée : refusée", async () => {
    expect(await getCompletedVisit(1, 501)).toEqual({ id: 501, serviceName: "Formule A" })
    expect(await getCompletedVisit(1, 601)).toBeNull()
    expect(await getCompletedVisit(1, 502)).toBeNull()
    expect(await getCompletedVisit(1, Number.NaN)).toBeNull()
  })
})

describe("L127 — cron", () => {
  it("publications dues : seules les « programmées » échues, nouvel essai respecté", async () => {
    postOf(21).nextAttemptAt = new Date(NOW.getTime() + 60000)
    expect((await findDuePosts(NOW)).map((p) => p.id)).toEqual([11])
  })

  it("lot limité : pas plus de publications que demandé par passage", async () => {
    for (let i = 0; i < 6; i++) h.tables.posts.push(post(40 + i, 1, "scheduled"))
    expect(await findDuePosts(NOW, 4)).toHaveLength(4)
  })

  it("« en cours » depuis plus de 15 min : échec « vérifiez », jamais remis en file", async () => {
    h.tables.posts.push(post(31, 1, "publishing", { lockedAt: new Date(NOW.getTime() - 16 * 60000) }))
    h.tables.posts.push(post(32, 2, "publishing", { lockedAt: new Date(NOW.getTime() - 5 * 60000) }))
    expect(await failStuckPosts(NOW)).toBe(1)
    expect(postOf(31)).toMatchObject({ status: "failed", lastErrorCode: "check_instagram" })
    expect(postOf(32).status).toBe("publishing")
  })

  it("renouvellement : seulement les jetons encore valides qui expirent bientôt", async () => {
    const r = await findAccountsExpiringBefore(NOW, new Date(NOW.getTime() + 7 * 86400000))
    expect(r.map((a) => a.companyId)).toEqual([1])
  })
})

describe("L127 — migration absente : aucun plantage", () => {
  it("lectures vides", async () => {
    h.fail = Object.assign(new Error("relation does not exist"), { code: "42P01" })
    expect(await getAccount(1)).toBeNull()
    expect(await listPosts(1)).toEqual([])
    expect(await findDuePosts(NOW)).toEqual([])
    expect(await failStuckPosts(NOW)).toBe(0)
    h.fail = new Error("wrapped", { cause: { code: "42P01" } })
    expect(await getAccount(1)).toBeNull()
  })

  it("autre erreur : remontée (pas masquée)", async () => {
    h.fail = Object.assign(new Error("down"), { code: "08006" })
    await expect(getAccount(1)).rejects.toThrow("down")
  })
})
