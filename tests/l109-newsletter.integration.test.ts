/**
 * L109 — Test d'intégration réelle : contraintes d'unicité de la newsletter.
 *
 * Exécute la VRAIE migration scripts/l109-newsletter-migration.sql dans un Postgres
 * en mémoire (PGlite, comme tests/l27-tenants.test.ts) : aucune base externe ni variable
 * d'environnement, donc le test tourne à chaque vérification au lieu d'être ignoré.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

const MIGRATION = readFileSync(join(process.cwd(), "scripts/l109-newsletter-migration.sql"), "utf8")
let pg: PGlite

const code = async (fn: () => Promise<unknown>) => {
  try {
    await fn()
    return null
  } catch (e) {
    return (e as { code?: string }).code ?? "error"
  }
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(MIGRATION)
})

describe("L109 newsletter (intégration réelle, PGlite)", () => {
  it("la migration est idempotente et laisse les envois suspendus", async () => {
    await pg.exec(MIGRATION)
    const s = await pg.query<{ paused: boolean }>(`SELECT paused FROM newsletter_settings WHERE id = 1`)
    expect(s.rows).toHaveLength(1)
    expect(s.rows[0].paused).toBe(true)
  })

  it("une campagne au maximum par date ; ON CONFLICT DO NOTHING ne renvoie rien", async () => {
    const insert = `INSERT INTO newsletter_campaigns ("sendDate","subject","newsIds","items") VALUES ('2099-01-07','s','[]','[]') ON CONFLICT ("sendDate") DO NOTHING RETURNING id`
    expect((await pg.query(insert)).rows).toHaveLength(1)
    expect((await pg.query(insert)).rows).toHaveLength(0)
  })

  it("un envoi au maximum par campagne et par adresse", async () => {
    const { rows } = await pg.query<{ id: number }>(
      `INSERT INTO newsletter_campaigns ("sendDate","subject","newsIds","items") VALUES ('2099-01-11','s','[]','[]') RETURNING id`,
    )
    const id = rows[0].id
    const insert = () => pg.query(`INSERT INTO newsletter_deliveries ("campaignId","email","dayKey") VALUES ($1,'a@b.fr','2099-01-11')`, [id])
    expect(await code(insert)).toBeNull()
    expect(await code(insert)).toBe("23505")
  })

  it("liste de blocage et événements webhook : clé primaire ; réglage unique id = 1", async () => {
    await pg.query(`INSERT INTO newsletter_blocklist ("email","reason") VALUES ('x@y.fr','unsubscribed') ON CONFLICT DO NOTHING`)
    expect(await code(() => pg.query(`INSERT INTO newsletter_blocklist ("email","reason") VALUES ('x@y.fr','bounced')`))).toBe("23505")
    await pg.query(`INSERT INTO newsletter_webhook_events ("id","type") VALUES ('evt_test_l109','email.complained')`)
    expect(
      await code(() => pg.query(`INSERT INTO newsletter_webhook_events ("id","type") VALUES ('evt_test_l109','email.complained')`)),
    ).toBe("23505")
    expect(await code(() => pg.query(`INSERT INTO newsletter_settings ("id") VALUES (2)`))).toBe("23514")
  })
})
