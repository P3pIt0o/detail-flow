import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { failureMessage, validatePost } from "@/lib/platform-social/model"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { isCompanyMediaPath, isPlatformMediaPath, mediaCompanyId } from "@/lib/flow/social/media-path"
import { zonedDateTime } from "@/lib/flow/social/schedule"
import { createOAuthState, signedMediaUrl, verifyMediaRequest, verifyOAuthState } from "@/lib/flow/social/signing"
import { completeOAuth } from "@/lib/flow/social/oauth"

/** L182 — règles pures : saisie, fuseau, isolation des chemins et des `state`, migration. */

process.env.BETTER_AUTH_SECRET = "secret-de-test-l182-assez-long"
const NOW = new Date("2026-12-13T10:00:00Z")
const JPG = "flow-social/platform-1-a.jpg"
const JPG2 = "flow-social/platform-1-b.jpg"
const MP4 = "flow-social/platform-1-v.mp4"

const raw = (over: Record<string, unknown> = {}) => ({
  account: "detailflow",
  type: "image",
  mediaPaths: [JPG],
  caption: "Bonjour",
  tag: "",
  date: "2026-12-15",
  time: "18:30",
  idempotencyKey: "cle-unique-0001",
  ...over,
})

describe("L182 — saisie d'une publication", () => {
  it("image valide : heure de Zurich convertie", () => {
    const r = validatePost(raw({ tag: "@atelier.a" }), NOW)
    expect(r).toMatchObject({ ok: true, value: { slot: "detailflow", kind: "image", taggedUsername: "atelier.a" } })
    if (r.ok) expect(r.value.scheduledAt.toISOString()).toBe("2026-12-15T17:30:00.000Z")
  })

  it("carrousel : ordre conservé ; story : légende retirée, vidéo admise", () => {
    const c = validatePost(raw({ type: "carousel", mediaPaths: [JPG2, JPG] }), NOW)
    expect(c.ok && c.value.mediaPaths).toEqual([JPG2, JPG])
    const s = validatePost(raw({ type: "story", mediaPaths: [MP4] }), NOW)
    expect(s.ok && s.value.caption).toBe("")
  })

  it.each([
    ["compte inconnu", { account: "autre" }],
    ["type inconnu", { type: "live" }],
    ["aucun média", { mediaPaths: [] }],
    ["carrousel d'une image", { type: "carousel" }],
    ["carrousel de 11 images", { type: "carousel", mediaPaths: Array.from({ length: 11 }, (_, i) => `flow-social/platform-${i}.jpg`) }],
    ["reel avec une image", { type: "reel" }],
    ["image avec une vidéo", { mediaPaths: [MP4] }],
    ["chemin d'une entreprise", { mediaPaths: ["flow-social/company-1-a.jpg"] }],
    ["adresse externe", { mediaPaths: ["https://evil.test/a.jpg"] }],
    ["traversée de dossier", { mediaPaths: ["flow-social/platform-..a.jpg"] }],
    ["même image deux fois", { type: "carousel", mediaPaths: [JPG, JPG] }],
    ["légende trop longue", { caption: "a".repeat(2201) }],
    ["identification invalide", { tag: "deux comptes" }],
    ["date impossible", { date: "2027-02-30" }],
    ["heure impossible", { time: "25:00" }],
    ["date passée", { date: "2026-12-12" }],
    ["clé absente", { idempotencyKey: "" }],
  ])("%s : refusé avec un message", (_l, over) => {
    const r = validatePost(raw(over), NOW)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.length).toBeGreaterThan(5)
  })
})

describe("L182 — fuseau Europe/Zurich", () => {
  const utc = (d: string, t: string) => zonedDateTime(d, t, "Europe/Zurich")?.toISOString()
  it("été (UTC+2) et hiver (UTC+1)", () => {
    expect(utc("2026-07-10", "18:30")).toBe("2026-07-10T16:30:00.000Z")
    expect(utc("2026-12-10", "18:30")).toBe("2026-12-10T17:30:00.000Z")
  })
  it("jours de changement d'heure", () => {
    expect(utc("2027-03-28", "12:00")).toBe("2027-03-28T10:00:00.000Z")
    expect(utc("2026-10-25", "12:00")).toBe("2026-10-25T11:00:00.000Z")
    // 02:30 n'existe pas au printemps et existe deux fois en automne : un instant proche, jamais null.
    expect(["2027-03-28T00:30:00.000Z", "2027-03-28T01:30:00.000Z"]).toContain(utc("2027-03-28", "02:30"))
    expect(["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]).toContain(utc("2026-10-25", "02:30"))
  })
})

describe("L182 — isolation plateforme / entreprise", () => {
  it("un chemin ne vaut que d'un côté", () => {
    expect(isPlatformMediaPath(JPG)).toBe(true)
    expect(mediaCompanyId(JPG)).toBeNull()
    expect(isCompanyMediaPath(1, JPG)).toBe(false)
    expect(isPlatformMediaPath("flow-social/company-1-a.jpg")).toBe(false)
    expect(isPlatformMediaPath("flow-social/platform-a.png")).toBe(false)
    expect(isPlatformMediaPath("flow-social/platform-a/b.jpg")).toBe(false)
  })

  it("adresse signée d'un média plateforme acceptée, falsification refusée", () => {
    const u = new URL(signedMediaUrl("https://site.test", MP4, NOW))
    const q = { p: u.searchParams.get("p"), e: u.searchParams.get("e"), s: u.searchParams.get("s") }
    expect(verifyMediaRequest(q, NOW)).toBe(true)
    expect(verifyMediaRequest({ ...q, p: JPG }, NOW)).toBe(false)
  })

  const platformState = () => createOAuthState({ companyId: 0, userId: "u1", nonce: "n", now: NOW, platform: "groomflow" })

  it("state plateforme : porte l'emplacement ; state entreprise : n'en porte aucun", () => {
    expect(verifyOAuthState(platformState(), NOW)?.platform).toBe("groomflow")
    const company = createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: NOW })
    expect(verifyOAuthState(company, NOW)?.platform).toBeUndefined()
    // Emplacement glissé dans un state d'entreprise : refusé en bloc.
    expect(verifyOAuthState(createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: NOW, platform: "groomflow" }), NOW)).toBeNull()
  })

  it("state plateforme refusé côté entreprise, sans appel ni écriture", async () => {
    const saveAccount = vi.fn()
    const client = { mode: "instagram" } as never
    const res = await completeOAuth(
      {
        code: "C",
        state: platformState(),
        error: null,
        cookieNonce: "n",
        member: { companyId: 1, userId: "u1" },
        redirectUri: "https://site.test/cb",
        now: NOW,
      },
      { client, encrypt: (p) => p, saveAccount },
    )
    expect(res).toEqual({ ok: false, reason: "company" })
    expect(saveAccount).not.toHaveBeenCalled()
  })
})

describe("L182 — issues de publication", () => {
  it("média refusé : le message ne propose pas « Annuler », absent d'une publication en échec", () => {
    expect(failureMessage("rejected")).not.toMatch(/annul/i)
  })

  it.each([1, 2])("media_publish en 500 avec le code Meta %i : issue inconnue", async (code) => {
    const client = createProviderClient({
      appId: "a",
      appSecret: "s",
      fetch: async () => new Response(JSON.stringify({ error: { code } }), { status: 500 }),
    })
    await expect(client.publish("T", "1", "c")).rejects.toMatchObject({ kind: "unknown_outcome" })
  })
})

describe("L182 — migration", () => {
  const sql = readFileSync(join(process.cwd(), "scripts/l182-platform-social-migration.sql"), "utf8")
  const code = sql.replace(/--.*$/gm, "")
  it("additive et idempotente", () => {
    expect(code).not.toMatch(/\b(DROP|RENAME|ALTER|DELETE|TRUNCATE|UPDATE)\b/i)
    const creates = code.match(/CREATE\s+(UNIQUE\s+)?(TABLE|INDEX)[^\n(]*/gi) ?? []
    expect(creates.length).toBeGreaterThanOrEqual(2)
    for (const c of creates) expect(c).toMatch(/IF NOT EXISTS/i)
  })
})
