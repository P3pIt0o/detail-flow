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
  changedFiles: ["docs/notes.md"],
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
  it.each([
    ".claude/hooks/lot.mjs",
    ".claude/settings.json",
    "CLAUDE.md",
    "docs/CLAUDE.md",
    ".github/workflows/ci.yml",
    "scripts/merge-decision.mjs",
    "scripts/smoke.mjs",
    "scripts/notify.mjs",
    "scripts/rollback-plan.mjs",
    "scripts/ci-check.mjs",
    "scripts/ci-db-guard.mjs",
    "tests/known-failures.json",
    "package.json",
    "tsconfig.json",
    "vitest.config.ts",
  ])("refuse un lot qui modifie un garde-fou : %s", (file) => {
    const d = decideMerge({ ...green, changedFiles: ["app/page.tsx", file] })
    expect(d.merge).toBe(false)
    expect(d.reasons.join(" ")).toContain("garde-fou")
  })
  it("refuse si la liste des fichiers modifiés est absente, vide ou mal formée (fail-closed)", () => {
    for (const changedFiles of [undefined, [], "app/page.tsx", [""], [42], ["./CLAUDE.md"], ["app/../CLAUDE.md"], ["/etc/x"]]) {
      expect(decideMerge({ ...green, changedFiles: changedFiles as string[] }).merge).toBe(false)
    }
  })
  // La déclaration de l'appelant ne suffit pas : les fichiers modifiés font foi.
  it.each(["scripts/x-migration.sql", "scripts/X.SQL", "lib/db/schema.ts", "drizzle/0001_init.sql", "drizzle/meta/_journal.json"])(
    "refuse une migration ou un schéma modifié, même déclaré absent : %s",
    (file) => {
      const d = decideMerge({ ...critical, changedFiles: ["app/page.tsx", file], migration: { present: false } })
      expect(d.merge).toBe(false)
      expect(d.reasons.join(" ")).toContain("schéma")
    },
  )
  it.each([
    "app/api/stripe/webhook/route.ts",
    "lib/db/index.ts",
    "app/admin/(dashboard)/actions.ts",
    "app/admin/(dashboard)/parametres/sms-actions.ts",
    "lib/billing/lifetime-checkout-action.ts",
    "lib/tenant.ts",
    "lib/booking/queries.ts",
    "lib/admin/queries.ts",
    "lib/payments/queries.ts",
    "lib/export/build.ts",
    "app/admin/(dashboard)/export/route.ts",
    "app/abonnements/gerer/acces/route.ts",
    "app/book/[slug]/page.tsx",
    "components/admin/x.tsx",
    "proxy.ts",
    "scripts/backfill.mjs",
    "docs/ok.md/../x",
  ])("exige les tests d'isolation d'après les fichiers, même avec touchesData: false : %s", (file) => {
    const input = { ...green, changedFiles: ["docs/notes.md", file], touchesData: false }
    expect(decideMerge(input).merge).toBe(false)
    // Un chemin mal formé reste refusé ; les autres passent avec les tests d'isolation.
    expect(decideMerge({ ...input, tenantIsolationTests: true }).merge).toBe(!file.includes(".."))
  })
  it.each(["docs/lots/x.md", "public/images/a.png", "tests/l99-x.test.ts", "README.md"])(
    "n'exige pas les tests d'isolation pour un fichier sans accès aux données : %s",
    (file) => {
      expect(decideMerge({ ...green, changedFiles: [file] }).merge).toBe(true)
    },
  )
  it("refuse un chemin entre guillemets (git échappe les noms non ASCII)", () => {
    expect(decideMerge({ ...green, changedFiles: ['".claude/hooks/\\303\\251.mjs"'] }).merge).toBe(false)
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
  it("refuse tout lot avec migration, avec ou sans branche de sauvegarde (migrations manuelles)", () => {
    for (const neonBackupBranch of [undefined, "main", "backup-l63"]) {
      expect(decideMerge({ ...green, migration: { present: true, neonBackupBranch } }).merge).toBe(false)
    }
  })
  it("exige les tests d'isolation aussi sur un lot faible ou moyen touchant les données", () => {
    for (const risk of ["faible", "moyen"]) {
      expect(decideMerge({ ...green, risk, touchesData: true }).merge).toBe(false)
      expect(decideMerge({ ...green, risk, touchesData: undefined }).merge).toBe(false)
      expect(decideMerge({ ...green, risk, touchesData: true, tenantIsolationTests: true }).merge).toBe(true)
    }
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

/** Réseau simulé : `finalUrl` imite l'adresse atteinte après redirection. */
function fakeSite(locHost: string, finalUrl?: (url: string) => string) {
  return (async (input: unknown) => {
    const url = String(input)
    const body = url.endsWith("/sitemap.xml") ? `<urlset><url><loc>https://${locHost}/a</loc></url></urlset>` : "ok"
    return { status: 200, url: finalUrl ? finalUrl(url) : url, text: async () => body }
  }) as unknown as typeof fetch
}

describe("smoke — hôte du sitemap et redirections", () => {
  const sitemap = async (baseUrl: string, locHost: string, expectedHost?: string) => {
    const r = await runSmoke({ baseUrl, expectedHost, fetchImpl: fakeSite(locHost), browser: false })
    return r.checks.find((c: { name: string }) => c.name.startsWith("Sitemap"))!.status
  }
  it("apex et www sont équivalents, dans les deux sens", async () => {
    expect(await sitemap("https://exemple.fr", "www.exemple.fr")).toBe("ok")
    expect(await sitemap("https://www.exemple.fr", "exemple.fr")).toBe("ok")
  })
  it("Preview : adresses canoniques acceptées avec l'hôte attendu seulement", async () => {
    const preview = "https://app-git-lot.vercel.app"
    expect(await sitemap(preview, "www.exemple.fr")).toBe("ko")
    expect(await sitemap(preview, "www.exemple.fr", "exemple.fr")).toBe("ok")
  })
  it("un domaine étranger reste refusé, avec ou sans l'option", async () => {
    for (const host of ["autre.example", "exemple.fr.autre.example", "sous.exemple.fr"]) {
      expect(await sitemap("https://exemple.fr", host)).toBe("ko")
      expect(await sitemap("https://app.vercel.app", host, "exemple.fr")).toBe("ko")
    }
  })
  it("redirection : apex vers www acceptée, autre origine ou protocole refusés", async () => {
    const run = (finalUrl: (url: string) => string) =>
      runSmoke({ baseUrl: "https://exemple.fr", fetchImpl: fakeSite("exemple.fr", finalUrl), browser: false })
    expect((await run((u) => u.replace("//exemple.fr", "//www.exemple.fr"))).ok).toBe(true)
    expect((await run((u) => u.replace("//exemple.fr", "//autre.example"))).ok).toBe(false)
    expect((await run((u) => u.replace("https:", "http:"))).ok).toBe(false)
  })
  it("navigateur lancé mais page en échec = « ko » ; navigateur absent = « non configuré »", async () => {
    const status = async (loadBrowser: () => Promise<unknown>) => {
      const r = await runSmoke({ baseUrl: "https://exemple.fr", fetchImpl: fakeSite("exemple.fr"), loadBrowser })
      return r.checks.find((c: { name: string }) => c.name.startsWith("Erreurs JS"))!.status
    }
    const failingPage = async () => ({
      launch: async () => ({
        newPage: async () => ({
          on: () => {},
          goto: async () => {
            throw new Error("Timeout 30000ms exceeded")
          },
        }),
        close: async () => {},
      }),
    })
    expect(await status(failingPage)).toBe("ko")
    expect(
      await status(async () => {
        throw new Error("module absent")
      }),
    ).toBe("non configuré")
  })
})

describe("C4 — smoke prod en échec, de bout en bout (URL simulée)", () => {
  it("smoke KO → revert préparé → notification envoyée", async () => {
    const down = (async (input: unknown) => ({ status: 500, url: String(input), text: async () => "" })) as unknown as typeof fetch
    const smoke = await runSmoke({ baseUrl: "https://exemple.fr", fetchImpl: down, browser: false })
    const plan = buildRollbackPlan({ mergeCommit: "a1b2c3d4e5f6", smokeOk: smoke.ok })
    expect(plan.commands).toEqual(["git revert a1b2c3d4e5f6"])
    const sent: string[] = []
    const r = await sendNotification({
      ...plan.notification!,
      env: { NTFY_TOPIC: "t" },
      fetchImpl: async (_url: unknown, init?: RequestInit) => {
        sent.push(String(init?.body))
        return new Response("")
      },
    })
    expect(r.sent).toBe(true)
    expect(sent[0]).toContain("a1b2c3d")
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
  it("nom de branche mal formé : plan et notification produits, nom non recopié", () => {
    const p = buildRollbackPlan({
      mergeCommit: sha,
      smokeOk: false,
      migration: { done: true, neonBackupBranch: "x y; rm -rf" },
    })
    expect(p.needed).toBe(true)
    expect(p.commands).toEqual([`git revert ${sha}`])
    expect(p.notification).toBeTruthy()
    expect(p.notes.join(" ")).toMatch(/mal formé/i)
    expect(JSON.stringify(p)).not.toContain("rm -rf")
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
  it("CLI : code de sortie 3 quand rien n'est envoyé", () => {
    const r = spawnSync("node", ["scripts/notify.mjs", "--title", "t", "--message", "m"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv,
    })
    expect(r.status).toBe(3)
  })
  it("la requête a un délai maximal", async () => {
    let signal: unknown
    await sendNotification({
      title: "t",
      message: "m",
      env: { NTFY_TOPIC: "t" },
      fetchImpl: async (_url: unknown, init?: RequestInit) => {
        signal = init?.signal
        return new Response("")
      },
    })
    expect(signal).toBeInstanceOf(AbortSignal)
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
  it("le job checks ne dépend pas du build (un build rouge ne saute pas les tests)", () => {
    expect(ci.slice(ci.indexOf("\n  checks:"))).not.toMatch(/\n\s+needs:/)
  })
  it("le job build ne définit aucune adresse de base, même factice", () => {
    const part = ci.slice(ci.indexOf("\n  build:"), ci.indexOf("\n  checks:"))
    expect(part).not.toMatch(/DATABASE_URL\s*:/)
    expect(part).not.toContain("postgres://")
  })
})
