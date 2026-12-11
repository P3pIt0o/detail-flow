import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/** L153 — chaque requête du moteur filtre par entreprise ; `companyId` de la session ou du cron. */
const read = (f: string) => readFileSync(f, "utf8")

describe("L153 — isolation (source)", () => {
  it("chaque requête SQL du moteur filtre par entreprise", () => {
    const queries = read("lib/flow/engine/store.ts").match(/sql`\s*SELECT[\s\S]*?`/g) ?? []
    expect(queries.length).toBeGreaterThan(7)
    for (const q of queries) expect(q).toContain('"companyId" = ${companyId}')
  })

  it("la demande d'avis des 90 jours filtre par entreprise", () => {
    const src = read("lib/notifications/outbox.ts")
    const fn = src.slice(src.indexOf("async function askedRecently"), src.indexOf("export type PassResult"))
    expect(fn).toContain('"companyId" = ${companyId}')
  })

  it("les nouveaux gestes tirent l'entreprise de la session", () => {
    const src = read("app/admin/(dashboard)/flow/reglages/actions.ts")
    // L156 : ligne « Stock » et accord de rythme passent par `setLineAction`, derrière `managed`.
    expect(src).toContain("export async function setLineAction(key: unknown, state: unknown)")
    expect(src).toMatch(/setLineAction[\s\S]{0,120}return managed\(async \(companyId\)/)
    expect(src).not.toMatch(/formData|searchParams/)
    expect(read("lib/flow/done-journal.ts")).toContain("loadEngineExtras(companyId")
  })
})
