/**
 * L109 — Test d'intégration réelle (BDD) : contraintes d'unicité de la newsletter.
 *
 * Ne s'exécute QUE si NEWSLETTER_TEST_DATABASE_URL est défini (base de test jetable,
 * migration scripts/l109-newsletter-migration.sql appliquée à la main). Lancé par le
 * développeur via dfguard. Tout se passe dans une transaction annulée (ROLLBACK).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Client } from "pg"

const TEST_URL = process.env.NEWSLETTER_TEST_DATABASE_URL

describe.skipIf(!TEST_URL || TEST_URL === process.env.DATABASE_URL || /prod|production|main/i.test(TEST_URL ?? ""))(
  "L109 newsletter (integration réelle)",
  () => {
    const client = new Client({ connectionString: TEST_URL })

    beforeAll(async () => {
      await client.connect()
      await client.query("BEGIN")
    })
    afterAll(async () => {
      await client.query("ROLLBACK")
      await client.end()
    })

    const savepoint = async (fn: () => Promise<unknown>) => {
      await client.query("SAVEPOINT sp")
      try {
        await fn()
        await client.query("RELEASE SAVEPOINT sp")
        return null
      } catch (e) {
        await client.query("ROLLBACK TO SAVEPOINT sp")
        return (e as { code?: string }).code ?? "error"
      }
    }

    it("une campagne au maximum par date ; ON CONFLICT DO NOTHING ne renvoie rien", async () => {
      const first = await client.query(
        `INSERT INTO newsletter_campaigns ("sendDate","subject","newsIds","items") VALUES ('2099-01-07','s','[]','[]') ON CONFLICT ("sendDate") DO NOTHING RETURNING id`,
      )
      expect(first.rowCount).toBe(1)
      const second = await client.query(
        `INSERT INTO newsletter_campaigns ("sendDate","subject","newsIds","items") VALUES ('2099-01-07','s','[]','[]') ON CONFLICT ("sendDate") DO NOTHING RETURNING id`,
      )
      expect(second.rowCount).toBe(0)
    })

    it("un envoi au maximum par campagne et par adresse", async () => {
      const { rows } = await client.query(
        `INSERT INTO newsletter_campaigns ("sendDate","subject","newsIds","items") VALUES ('2099-01-11','s','[]','[]') RETURNING id`,
      )
      const id = rows[0].id
      await client.query(`INSERT INTO newsletter_deliveries ("campaignId","email","dayKey") VALUES ($1,'a@b.fr','2099-01-11')`, [id])
      const code = await savepoint(() =>
        client.query(`INSERT INTO newsletter_deliveries ("campaignId","email","dayKey") VALUES ($1,'a@b.fr','2099-01-11')`, [id]),
      )
      expect(code).toBe("23505")
    })

    it("liste de blocage et événements webhook : clé primaire ; réglage unique id = 1", async () => {
      await client.query(`INSERT INTO newsletter_blocklist ("email","reason") VALUES ('x@y.fr','unsubscribed') ON CONFLICT DO NOTHING`)
      expect(await savepoint(() => client.query(`INSERT INTO newsletter_blocklist ("email","reason") VALUES ('x@y.fr','bounced')`))).toBe("23505")
      await client.query(`INSERT INTO newsletter_webhook_events ("id","type") VALUES ('evt_test_l109','email.complained')`)
      expect(
        await savepoint(() => client.query(`INSERT INTO newsletter_webhook_events ("id","type") VALUES ('evt_test_l109','email.complained')`)),
      ).toBe("23505")
      expect(await savepoint(() => client.query(`INSERT INTO newsletter_settings ("id") VALUES (2)`))).toBe("23514")
      const s = await client.query(`SELECT paused FROM newsletter_settings WHERE id = 1`)
      expect(s.rows[0]?.paused ?? true).toBe(true)
    })
  },
)
