import { execFile, spawnSync } from "node:child_process"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { decideMerge } from "../scripts/merge-decision.mjs"
import { sendNotification } from "../scripts/notify.mjs"
import { buildRollbackPlan } from "../scripts/rollback-plan.mjs"
import { runSmoke } from "../scripts/smoke.mjs"

/** L63b — briques d'automatisation : décision de fusion, smoke, notification, retour arrière. Sans réseau externe ni BDD. */

const okReview = { verdict: "OK", bloquant: 0, majeur: 0 }
const green = {
  ci: "success",
  smoke: "ok",
  smokeIncomplete: false,
  risk: "faible",
  touchesData: false,
  tenantIsolationTests: false,
  touchesHooks: false,
  migration: { present: false },
}
const critical = {
  ...green,
  risk: "critique",
  touchesData: true,
  tenantIsolationTests: true,
  reviews: { metier: okReview, securite: okReview, verificateur: okReview },
}

describe("C3 — décision de fusion", () => {
  it("accepte quand tout est vert (lot faible)", () => {
    expect(decideMerge(green).merge).toBe(true)
  })
  it("refuse si la CI est rouge, absente ou en cours", () => {
    for (const ci of ["failure", undefined, "pending"]) {
      expect(decideMerge({ ...green, ci }).merge).toBe(false)
    }
  })
  it("refuse si le smoke Preview est KO ou absent", () => {
    for (const smoke of ["ko", undefined, "non configuré"]) {
      expect(decideMerge({ ...green, smoke }).merge).toBe(false)
    }
  })
  it("refuse un smoke « OK PARTIEL » ou sans information d'exhaustivité", () => {
    expect(decideMerge({ ...green, smokeIncomplete: true }).merge).toBe(false)
    expect(decideMerge({ ...green, smokeIncomplete: undefined }).merge).toBe(false)
  })
  it("refuse un nom de branche de sauvegarde avec « .. »", () => {
    expect(
      decideMerge({ ...green, migration: { present: true, neonBackupBranch: "backup/../x" } }).merge,
    ).toBe(false)
  })
  it("refuse sans entrée valide (fail-closed)", () => {
    expect(decideMerge(undefined).merge).toBe(false)
    expect(decideMerge({}).merge).toBe(false)
  })
})

describe("C2b — lot critique", () => {
  it("accepte avec 3 relectures OK et tests d'isolation tenant", () => {
    expect(decideMerge(critical).merge).toBe(true)
  })
  it("refuse si une relecture manque ou n'est pas OK", () => {
    for (const k of ["metier", "securite", "verificateur"]) {
      const missing = { ...critical.reviews, [k]: undefined }
      expect(decideMerge({ ...critical, reviews: missing }).merge).toBe(false)
      const ko = { ...critical.reviews, [k]: { verdict: "A_CORRIGER", bloquant: 0, majeur: 0 } }
      expect(decideMerge({ ...critical, reviews: ko }).merge).toBe(false)
    }
  })
  it("refuse si BLOQUANT ou MAJEUR > 0, même avec verdict OK", () => {
    const r = { ...critical.reviews, metier: { verdict: "OK", bloquant: 0, majeur: 1 } }
    expect(decideMerge({ ...critical, reviews: r }).merge).toBe(false)
    const r2 = { ...critical.reviews, securite: { verdict: "OK", bloquant: 1, majeur: 0 } }
    expect(decideMerge({ ...critical, reviews: r2 }).merge).toBe(false)
  })
  it("refuse sans tests d'isolation tenant A/B sur un lot touchant données/API", () => {
    expect(decideMerge({ ...critical, tenantIsolationTests: false }).merge).toBe(false)
  })
  it("refuse toujours un lot touchant .claude/hooks/**", () => {
    expect(decideMerge({ ...critical, touchesHooks: true }).merge).toBe(false)
    expect(decideMerge({ ...green, touchesHooks: true }).merge).toBe(false)
  })
  it("refuse une migration non journalisée (sans branche de sauvegarde Neon)", () => {
    expect(decideMerge({ ...green, migration: { present: true } }).merge).toBe(false)
    expect(
      decideMerge({ ...green, migration: { present: true, neonBackupBranch: "backup-l63" } }).merge,
    ).toBe(true)
  })
  it("refuse si l'information « migration » est absente ou mal formée (fail-closed)", () => {
    const { migration: _m, ...sansMigration } = green
    expect(decideMerge(sansMigration).merge).toBe(false)
    expect(decideMerge({ ...green, migration: {} }).merge).toBe(false)
    expect(decideMerge({ ...green, migration: { present: "non" } }).merge).toBe(false)
    expect(decideMerge({ ...green, migration: { present: true, neonBackupBranch: "x y; rm" } }).merge).toBe(false)
  })
})

describe("smoke", () => {
  let server: Server
  let base = ""
  let mode: "ok" | "ko" | "foreign" | "empty" = "ok"
  beforeAll(async () => {
    server = createServer((req, res) => {
      const host = req.headers.host
      if (mode === "ko") {
        res.statusCode = 500
        return res.end("boom")
      }
      if (req.url === "/sitemap.xml") {
        if (mode === "empty") return res.end("<urlset></urlset>")
        const loc = mode === "foreign" ? "https://autre-domaine.example/x" : `http://${host}/a`
        res.setHeader("content-type", "application/xml")
        return res.end(`<urlset><url><loc>${loc}</loc></url></urlset>`)
      }
      res.statusCode = req.url?.startsWith("/book/") ? 404 : 200
      res.end("ok")
    })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise((r) => server.close(() => r(undefined))))

  it("OK : 200 + sitemap sur le bon domaine ; démo non configurée jamais « ok »", async () => {
    mode = "ok"
    const r = await runSmoke({ baseUrl: base, browser: false })
    expect(r.ok).toBe(true)
    const demo = r.checks.filter((c: { name: string }) => /démo/i.test(c.name))
    expect(demo.length).toBeGreaterThan(0)
    expect(demo.every((c: { status: string }) => c.status === "non configuré")).toBe(true)
  })
  it("mode strict : un contrôle « non configuré » fait échouer ; sinon OK partiel signalé", async () => {
    mode = "ok"
    const lax = await runSmoke({ baseUrl: base, browser: false })
    expect(lax.ok).toBe(true)
    expect(lax.incomplete).toBe(true)
    const strict = await runSmoke({ baseUrl: base, browser: false, strict: true })
    expect(strict.ok).toBe(false)
  })
  it("KO : sitemap vide → échec", async () => {
    mode = "empty"
    expect((await runSmoke({ baseUrl: base, browser: false })).ok).toBe(false)
  })
  it("KO : 500 → échec", async () => {
    mode = "ko"
    expect((await runSmoke({ baseUrl: base, browser: false })).ok).toBe(false)
  })
  it("KO : sitemap hors domaine → échec", async () => {
    mode = "foreign"
    expect((await runSmoke({ baseUrl: base, browser: false })).ok).toBe(false)
  })
  it("CLI : code de sortie 1 sur 500, et en --strict sur contrôles non configurés", async () => {
    const run = (args: string[]) =>
      new Promise<number>((resolve) => {
        const env = { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv
        execFile("node", ["scripts/smoke.mjs", ...args], { env }, (err: Error | null) =>
          resolve(err ? ((err as { code?: number }).code ?? 1) : 0),
        )
      })
    mode = "ko"
    expect(await run([base])).toBe(1)
    mode = "ok"
    expect(await run([base, "--strict"])).toBe(1)
  })
  it("tenant de démo fourni mais introuvable → échec", async () => {
    mode = "ok"
    const r = await runSmoke({ baseUrl: base, demoSlug: "inexistant", browser: false })
    expect(r.ok).toBe(false)
  })
})

describe("C4 — plan de retour arrière", () => {
  const sha = "a1b2c3d4e5f6"
  it("prépare un revert du commit de fusion, sans --force, et cite la branche Neon", () => {
    const p = buildRollbackPlan({
      mergeCommit: sha,
      smokeOk: false,
      migration: { done: true, neonBackupBranch: "backup-l63" },
    })
    expect(p.needed).toBe(true)
    expect(p.commands).toEqual([`git revert ${sha}`])
    expect(JSON.stringify(p)).not.toMatch(/--force|-f\b|push/)
    expect(p.notes.join(" ")).toContain("backup-l63")
    expect(p.notification!.message).toBeTruthy()
  })
  it("CLI : code 1, revert préparé, aucun --force ; code 0 si smoke OK ; code 2 sans commit", () => {
    const run = (args: string[]) =>
      spawnSync("node", ["scripts/rollback-plan.mjs", ...args], { encoding: "utf8", env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv })
    const bad = run(["--merge-commit", sha])
    expect(bad.status).toBe(1)
    expect(bad.stdout).toContain(`git revert ${sha}`)
    expect(bad.stdout).not.toMatch(/--force/)
    expect(run(["--merge-commit", sha, "--smoke-ok"]).status).toBe(0)
    expect(run([]).status).toBe(2)
  })
  it("pas de retour arrière si le smoke est OK", () => {
    expect(buildRollbackPlan({ mergeCommit: sha, smokeOk: true }).needed).toBe(false)
  })
  it("refuse un identifiant de commit douteux (injection)", () => {
    expect(() => buildRollbackPlan({ mergeCommit: "abc; rm -rf /", smokeOk: false })).toThrow()
  })
  it("migration faite sans branche de sauvegarde → signalé", () => {
    const p = buildRollbackPlan({ mergeCommit: sha, smokeOk: false, migration: { done: true } })
    expect(p.notes.join(" ")).toMatch(/aucune branche de sauvegarde/i)
  })
})

describe("notify", () => {
  it("sans NTFY_TOPIC : aucune requête, sortie propre", async () => {
    let called = 0
    const r = await sendNotification({
      title: "t",
      message: "m",
      env: {},
      fetchImpl: async () => {
        called++
        return new Response("")
      },
    })
    expect(r.sent).toBe(false)
    expect(called).toBe(0)
  })
  it("le topic n'apparaît jamais dans le résultat ni les erreurs", async () => {
    const env = { NTFY_TOPIC: "secret-topic-xyz" }
    const r = await sendNotification({
      title: "Lot L63",
      message: "Fusionné",
      link: "https://github.com/x/y/pull/1",
      env,
      fetchImpl: async () => {
        throw new Error("réseau secret-topic-xyz")
      },
    })
    expect(r.sent).toBe(false)
    expect(JSON.stringify(r)).not.toContain("secret-topic-xyz")
  })
  it("n'écarte pas « j'ai » ni une branche contenant « ia » en minuscules", async () => {
    let called = 0
    const r = await sendNotification({
      title: "Retour arrière",
      message: "J'ai préparé le plan ; branche backup-ia-l63",
      env: { NTFY_TOPIC: "t" },
      fetchImpl: async () => {
        called++
        return new Response("")
      },
    })
    expect(r.sent).toBe(true)
    expect(called).toBe(1)
  })
  it("refuse un texte mentionnant Claude ou l'IA", async () => {
    let called = 0
    const r = await sendNotification({
      title: "Lot",
      message: "Fait par Claude",
      env: { NTFY_TOPIC: "t" },
      fetchImpl: async () => {
        called++
        return new Response("")
      },
    })
    expect(r.sent).toBe(false)
    expect(called).toBe(0)
  })
})

describe("CI : job build sans secret", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8")
  it("contient un job build qui lance pnpm build", () => {
    expect(ci).toMatch(/\n  build:/)
    expect(ci).toContain("pnpm build")
  })
  it("le job build ne reçoit aucun secret", () => {
    const start = ci.indexOf("\n  build:")
    const end = ci.indexOf("\n  checks:")
    expect(start).toBeGreaterThan(-1)
    const part = ci.slice(start, end > start ? end : undefined)
    expect(part).not.toContain("secrets.")
  })
  it("le job build ne définit aucune adresse de base, même factice", () => {
    const part = ci.slice(ci.indexOf("\n  build:"), ci.indexOf("\n  checks:"))
    expect(part).not.toMatch(/DATABASE_URL\s*:/)
    expect(part).not.toContain("postgres://")
  })
})
