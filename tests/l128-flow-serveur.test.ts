import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L128 — côté serveur : filtres tenant des requêtes, règles SMS, envois
 * immédiats (même outbox et même désinscription que l'existant), cron isolé,
 * actions réservées au propriétaire, migration additive. Base simulée.
 */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

const h = vi.hoisted(() => ({
  queries: [] as Array<{ text: string; values: unknown[] }>,
  balance: 5,
  smsResult: { ok: true } as { ok: boolean; skipped?: boolean },
  smsAllowed: true,
  sendSms: vi.fn(),
  confirmSmsDebit: vi.fn(async () => true),
}))

vi.mock("@/lib/db", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres")
  const schema = await import("@/lib/db/schema")
  const client = {
    query: async (q: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof q === "string" ? q : q.text
      h.queries.push({ text, values: values ?? (typeof q === "string" ? [] : (q.values ?? [])) })
      return { rows: [], fields: [], rowCount: 0, command: "SELECT" }
    },
  }
  return { db: drizzle({ client: client as never, schema }) }
})
vi.mock("@/lib/sms/credits", () => ({
  getSmsBalance: async () => ({ balance: h.balance, granted: 0, purchased: 0 }),
  confirmSmsDebit: h.confirmSmsDebit,
}))
vi.mock("@/lib/sms/send", () => ({ sendSms: h.sendSms }))
vi.mock("@/lib/notifications/outbox", () => ({ requestReviewNow: vi.fn(), offerNextBookingNow: vi.fn() }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async (_c: number, key: string) => key === "sms" && h.smsAllowed }))

import { flowAnswerDeps, listPendingCheckins, ownerSmsReady, passDeps, processFlowCalls, sendOwnerSms } from "@/lib/flow/calls-store"

const visit = { id: 10, customerName: "Marie", customerEmail: "M@x.fr", customerPhone: "0611111111", label: "", completed: true }

describe("L128 — requêtes filtrées par tenant", () => {
  beforeEach(() => {
    h.queries.length = 0
  })
  it("chaque lecture / écriture d'une table tenant porte le companyId de la session", async () => {
    const C = 777
    await flowAnswerDeps.visit(C, 10)
    await flowAnswerDeps.settings(C)
    await flowAnswerDeps.saveSettings(C, { enabled: true, mode: "daily", callTime: "18:30", inviteAnswered: true, retired: [], autoAnswers: {} })
    await flowAnswerDeps.claimAnswer(C, 10, "review", "yes", {})
    await flowAnswerDeps.setOutcome(C, 5, "sent")
    await flowAnswerDeps.releaseAnswer(C, 5)
    await flowAnswerDeps.recentManual(C, "review")
    await flowAnswerDeps.answered(C, [10])
    await flowAnswerDeps.addNote(C, visit, "rayure")
    await flowAnswerDeps.hasUpcoming(C, visit)
    await listPendingCheckins(C)
    expect(h.queries.length).toBeGreaterThanOrEqual(10)
    for (const q of h.queries) {
      expect(q.text, q.text).toMatch(/"companyId"/)
      expect(q.values, q.text).toContain(C)
    }
  })
  it("relances : seulement les tenants où Flow est activé, plus anciennes d'abord ; abandon gardé réclamé", async () => {
    const d = passDeps()
    await d.dueFollowUps(new Date())
    expect(h.queries[0].text).toMatch(/inner join "flow_call_settings" on \("flow_call_settings"\."companyId" = "flow_journal"\."companyId" and "flow_call_settings"\."enabled" = \$\d+\)/)
    expect(h.queries[0].values).toContain(true)
    expect(h.queries[0].text).toMatch(/order by "flow_journal"\."follow_up_at" asc/)
    await d.releaseFollowUp(7, 5, "failed:1")
    await d.releaseFollowUp(7, 5, "abandoned")
    expect(h.queries[1].text).toMatch(/"follow_up_sent_at" = \$\d+/)
    expect(h.queries[2].text).not.toMatch(/follow_up_sent_at/)
    for (const q of h.queries.slice(1)) expect(q.values).toContain(7)
  })
  it("la série de 3 ne compte que les réponses dont l'action a abouti", async () => {
    await flowAnswerDeps.recentManual(1, "review")
    expect(h.queries[0].text).toMatch(/"flow_journal"\."outcome" in \(\$\d+, \$\d+, \$\d+\)/)
    expect(h.queries[0].values).toEqual(expect.arrayContaining(["sent", "already", "none"]))
  })
  it("réservation d'un autre tenant : introuvable (requête restreinte au tenant demandeur)", async () => {
    expect(await flowAnswerDeps.visit(2, 10)).toBeNull()
    expect(h.queries[0].text).toMatch(/"bookings"\."id" = \$1 and "bookings"\."companyId" = \$2/)
    expect(h.queries[0].values).toEqual([10, 2, 1])
  })
  it("identifiant invalide : aucune requête", async () => {
    expect(await flowAnswerDeps.visit(1, -3)).toBeNull()
    expect(await flowAnswerDeps.visit(1, Number.NaN)).toBeNull()
    expect(h.queries).toHaveLength(0)
  })
  it("interrupteur NOTIFICATIONS_ENABLED coupé : aucun accès base", async () => {
    delete process.env.NOTIFICATIONS_ENABLED
    expect(await processFlowCalls(new Date())).toEqual({ ran: false, reason: "disabled" })
    expect(h.queries).toHaveLength(0)
  })
  it("sans migration : la passe cron ne fait rien d'autre que vérifier les tables", async () => {
    process.env.NOTIFICATIONS_ENABLED = "true"
    expect(await processFlowCalls(new Date())).toEqual({ ran: false, reason: "migration_pending" })
    expect(h.queries).toHaveLength(1)
    expect(h.queries[0].text).toContain("information_schema.tables")
    delete process.env.NOTIFICATIONS_ENABLED
  })
})

describe("L128 — SMS au propriétaire (mêmes règles que le rappel SMS)", () => {
  beforeEach(() => {
    h.sendSms.mockReset().mockImplementation(async () => h.smsResult)
    h.confirmSmsDebit.mockClear()
    h.balance = 5
    h.smsResult = { ok: true }
  })
  it("envoi réussi : un crédit débité, sur le bon tenant", async () => {
    expect(await sendOwnerSms(3, "33612345678", "texte")).toBe(true)
    expect(h.sendSms).toHaveBeenCalledWith({ to: "33612345678", message: "texte", companyId: 3 })
    expect(h.confirmSmsDebit).toHaveBeenCalledTimes(1)
    expect(h.confirmSmsDebit).toHaveBeenCalledWith(3)
  })
  it("solde nul : rien n'est envoyé", async () => {
    h.balance = 0
    expect(await sendOwnerSms(3, "33612345678", "texte")).toBe(false)
    expect(h.sendSms).not.toHaveBeenCalled()
  })
  it("écran /admin/flow : SMS signalés indisponibles sans droit ou sans solde", async () => {
    expect(await ownerSmsReady(3)).toBe(true)
    h.balance = 0
    expect(await ownerSmsReady(3)).toBe(false)
    h.balance = 5
    h.smsAllowed = false
    expect(await ownerSmsReady(3)).toBe(false)
    h.smsAllowed = true
  })
  it("droit SMS absent ou échec d'envoi : aucun débit", async () => {
    h.smsResult = { ok: false, skipped: true }
    expect(await sendOwnerSms(3, "33612345678", "texte")).toBe(false)
    expect(h.confirmSmsDebit).not.toHaveBeenCalled()
  })
})

describe("L128 — migration et variables d'env", () => {
  const sqlText = readFileSync("scripts/flow-appels-migration.sql", "utf8")
  it("additive et idempotente", () => {
    expect(sqlText).not.toMatch(/\b(DROP|RENAME|ALTER\s+COLUMN|TRUNCATE)\b|(?<!ON )DELETE/i)
    const creates = sqlText.match(/CREATE (UNIQUE )?(TABLE|INDEX)/g) ?? []
    const idempotent = sqlText.match(/CREATE (UNIQUE )?(TABLE|INDEX) IF NOT EXISTS/g) ?? []
    expect(creates.length).toBeGreaterThan(0)
    expect(idempotent.length).toBe(creates.length)
  })
  it("anti-doublon par index unique en base", () => {
    expect(sqlText).toMatch(/UNIQUE INDEX IF NOT EXISTS flow_call_settings_companyId_idx\s+ON flow_call_settings \("companyId"\)/)
    expect(sqlText).toMatch(/UNIQUE INDEX IF NOT EXISTS flow_call_runs_companyId_run_key_idx\s+ON flow_call_runs \("companyId", run_key\)/)
    expect(sqlText).toMatch(/UNIQUE INDEX IF NOT EXISTS flow_journal_companyId_bookingId_question_idx\s+ON flow_journal \("companyId", "bookingId", question\)/)
    expect(sqlText).toMatch(/enabled\s+boolean NOT NULL DEFAULT false/)
  })
  it("FLOW_VOICE_PROVIDER documentée sans valeur", () => {
    expect(readFileSync(".env.example", "utf8")).toMatch(/^FLOW_VOICE_PROVIDER=""$/m)
  })
})
