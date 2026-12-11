import { describe, it, expect, vi, beforeEach } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

/**
 * L90 — couche base des campagnes, avec une base simulée : on vérifie les
 * paramètres réellement liés (companyId, statut gardé) et l'absence d'écriture
 * quand un jeton est faux ou d'un autre tenant.
 */
vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({
  execute: vi.fn(),
  insertValues: vi.fn(),
  sendEmail: vi.fn(),
  sendSms: vi.fn(),
}))

vi.mock("@/lib/db", () => {
  const tx = {
    execute: m.execute,
    insert: () => ({
      values: (v: unknown) => {
        m.insertValues(v)
        return { returning: async () => [{ id: 99 }] }
      },
    }),
  }
  return { db: { execute: m.execute, transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } }
})
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: vi.fn(async () => true) }))
vi.mock("@/lib/email/send", () => ({ sendEmail: m.sendEmail }))
vi.mock("@/lib/sms/send", () => ({ sendSms: m.sendSms }))

import {
  resolveSignedRecipient,
  unsubscribeSigned,
  recordClickSigned,
  cancelScheduledCampaign,
  listCampaigns,
  passPorts,
  createPorts,
} from "@/lib/campaigns/store"
import { makeCampaignToken } from "@/lib/campaigns/tokens"

const dialect = new PgDialect()
const q = (i: number) => dialect.sqlToQuery(m.execute.mock.calls[i][0] as SQL)
const all = () => m.execute.mock.calls.map((c) => dialect.sqlToQuery(c[0] as SQL))

const SECRET = "secret-de-test-".repeat(3)
const REF = "AbCdEfGhIjKlMnOp"
const rows = (r: unknown[]) => ({ rows: r })

beforeEach(() => {
  m.execute.mockReset()
  m.insertValues.mockReset()
  process.env.BETTER_AUTH_SECRET = SECRET
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detailflow.fr"
})

describe("L90 — liens publics signés", () => {
  it("jeton valide : destinataire retrouvé, aucune écriture (GET)", async () => {
    m.execute.mockResolvedValueOnce(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: "33611111111" }]))
    const r = await resolveSignedRecipient("u", REF, makeCampaignToken("u", 1, REF, SECRET))
    expect(r).toMatchObject({ id: 5, companyId: 1 })
    expect(m.execute).toHaveBeenCalledTimes(1)
    expect(q(0).sql).toMatch(/^\s*SELECT/)
  })

  it("jeton émis pour le tenant B, ligne du tenant A : refusé", async () => {
    m.execute.mockResolvedValueOnce(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: null }]))
    expect(await resolveSignedRecipient("u", REF, makeCampaignToken("u", 2, REF, SECRET))).toBeNull()
  })

  it("référence invalide : aucune requête", async () => {
    expect(await resolveSignedRecipient("u", "'; DROP TABLE x", "t")).toBeNull()
    expect(m.execute).not.toHaveBeenCalled()
  })

  it("désinscription (POST) : e-mail et téléphone, avec le companyId de la ligne", async () => {
    m.execute
      .mockResolvedValueOnce(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: "33611111111" }]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ name: "Lavage A", timezone: "Europe/Paris", slug: "a" }]))
    const r = await unsubscribeSigned(REF, makeCampaignToken("u", 1, REF, SECRET))
    expect(r).toEqual({ ok: true, companyName: "Lavage A" })
    const inserts = all().filter((x) => /INSERT INTO client_campaign_unsubscribes/.test(x.sql))
    expect(inserts.map((x) => x.params)).toEqual([
      [1, "a@ex.fr"],
      [1, "33611111111"],
    ])
  })

  it("désinscription avec un jeton de clic (autre usage) ou falsifié : aucune écriture", async () => {
    m.execute.mockResolvedValue(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: null }]))
    expect(await unsubscribeSigned(REF, makeCampaignToken("c", 1, REF, SECRET))).toEqual({ ok: false })
    expect(await unsubscribeSigned(REF, "x".repeat(32))).toEqual({ ok: false })
    expect(all().some((x) => /INSERT|UPDATE/.test(x.sql))).toBe(false)
  })

  it("clic : enregistré pour la ligne du tenant, redirection vers SA page de réservation", async () => {
    m.execute
      .mockResolvedValueOnce(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: null }]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ name: "Lavage A", timezone: "Europe/Paris", slug: "lavage-a" }]))
    const url = await recordClickSigned(REF, makeCampaignToken("c", 1, REF, SECRET))
    expect(url).toBe("https://www.detailflow.fr/r/lavage-a") // L108 : lien de réservation = tunnel /r/<slug>
    expect(q(1).sql).toContain('"clickedAt" IS NULL')
    expect(q(1).params).toEqual(expect.arrayContaining([5, 1]))
  })

  it("clic avec jeton d'un autre tenant : rien d'enregistré, pas de redirection", async () => {
    m.execute.mockResolvedValueOnce(rows([{ id: 5, companyId: 1, email: "a@ex.fr", phone: null }]))
    expect(await recordClickSigned(REF, makeCampaignToken("c", 2, REF, SECRET))).toBeNull()
    expect(m.execute).toHaveBeenCalledTimes(1)
  })
})

describe("L90 — isolation des requêtes admin", () => {
  it("historique : filtré par le companyId de l'appelant", async () => {
    m.execute.mockResolvedValueOnce(rows([]))
    await listCampaigns(2)
    expect(q(0).sql).toContain('WHERE c."companyId" = $')
    expect(q(0).params).toContain(2)
    expect(q(0).params).not.toContain(1)
  })

  it("annulation : seulement une campagne programmée ou en cours DU tenant, crédits rendus en une instruction", async () => {
    m.execute.mockResolvedValueOnce(rows([{ cancelled: 0, refunded: 0 }]))
    expect(await cancelScheduledCampaign(2, 7)).toBe(false)
    const { sql, params } = q(0)
    expect(sql).toContain('WHERE id = $')
    expect(sql).toContain('"companyId" = $')
    expect(sql).toContain("UPDATE sms_credits")
    expect(params).toEqual(expect.arrayContaining([7, 2, "scheduled", "sending"]))
    expect(params).not.toContain("done")
  })
})

describe("L90 — passe : écritures gardées", () => {
  it("échec : crédit rendu seulement si la ligne était « en cours » (une seule fois)", async () => {
    m.execute.mockResolvedValueOnce(rows([]))
    await passPorts().finish(1, 42, "failed", new Date("2026-11-27T10:00:00Z"), "sms_failed")
    const { sql, params } = q(0)
    expect(sql).toContain("status = 'sending'")
    expect(sql).toContain("UPDATE sms_credits")
    expect(params).toEqual(expect.arrayContaining([42, 1, "failed"]))
  })

  it("« à vérifier » : aucun crédit rendu", async () => {
    m.execute.mockResolvedValueOnce(rows([]))
    await passPorts().finish(1, 42, "uncertain", new Date(), "sms_uncertain")
    expect(q(0).sql).not.toContain("sms_credits")
  })

  it("réclamation : verrou par entreprise puis limite horaire appliquée", async () => {
    m.execute
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ n: 100 }]))
    const got = await passPorts().claim(3, 9, new Date(), (n) => Math.max(0, 100 - n))
    expect(got).toEqual([])
    expect(q(0).sql).toContain("pg_advisory_xact_lock")
    expect(q(0).params).toContain(3)
    expect(m.execute).toHaveBeenCalledTimes(2)
  })

  it("création, solde insuffisant : rien n'est inséré", async () => {
    // Verrou, recherche d'une campagne identique, débit refusé, lecture du solde.
    m.execute
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ balance: 3 }]))
    const res = await createPorts().persist({
      companyId: 1,
      createdByUserId: "u",
      draft: { segment: "all", serviceId: null, channel: "sms", subject: null, body: "x", scheduledAt: new Date() },
      serviceName: null,
      recipients: [],
      creditsNeeded: 4,
    })
    expect(res).toEqual({ ok: false, reason: "insufficient_credits", balance: 3 })
    expect(m.insertValues).not.toHaveBeenCalled()
    expect(q(0).sql).toContain("pg_advisory_xact_lock")
    expect(q(1).params).toContain(1)
    expect(q(2).sql).toContain("balance >= $")
  })
})
