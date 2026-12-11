import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const requireSuperAdmin = vi.fn()
const setNewsletterPaused = vi.fn()
const importNewsletterContacts = vi.fn()
vi.mock("@/lib/admin", () => ({ requireSuperAdmin }))
vi.mock("@/lib/newsletter/store", () => ({ setNewsletterPaused, importNewsletterContacts }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const actions = () => import("@/app/super-admin/nouveautes/actions")

const csvForm = (text: string) => {
  const fd = new FormData()
  fd.set("file", new Blob([text], { type: "text/csv" }), "c.csv")
  return fd
}
const pauseForm = (paused: "0" | "1") => {
  const fd = new FormData()
  fd.set("paused", paused)
  return fd
}

beforeEach(() => {
  vi.clearAllMocks()
  requireSuperAdmin.mockResolvedValue({ id: "u1", email: "admin@detailflow.fr" })
  importNewsletterContacts.mockResolvedValue({ added: 1, updated: 0 })
  setNewsletterPaused.mockResolvedValue(undefined)
  process.env.NEWSLETTER_FROM = "DetailFlow <bonjour@nouveautes.detailflow.fr>"
  process.env.RESEND_WEBHOOK_SECRET = "whsec_x"
  process.env.RESEND_API_KEY = "re_x"
  process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"
  process.env.EMAIL_FROM = "DetailFlow <contact@detailflow.fr>"
})

describe("L109 — actions super-admin", () => {
  it("non super-admin : import, activation et suspension refusés sans écriture", async () => {
    requireSuperAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"))
    const a = await actions()
    await expect(a.importNewsletterContactsAction(null, csvForm("email;pays\na@b.fr;FR"))).rejects.toThrow()
    await expect(a.setNewsletterPausedAction(null, pauseForm("0"))).rejects.toThrow()
    await expect(a.setNewsletterPausedAction(null, pauseForm("1"))).rejects.toThrow()
    expect(importNewsletterContacts).not.toHaveBeenCalled()
    expect(setNewsletterPaused).not.toHaveBeenCalled()
  })

  it("super-admin : import CSV avec bilan", async () => {
    const a = await actions()
    const r = await a.importNewsletterContactsAction(null, csvForm("email;pays\na@b.fr;FR\nmauvais;FR\n"))
    expect(r).toEqual({ ok: true, message: "1 ajouté(s), 0 mis à jour, 1 ligne(s) refusée(s)." })
    expect(importNewsletterContacts).toHaveBeenCalledWith([
      { email: "a@b.fr", firstName: null, company: null, country: "FR", consent: false, source: null },
    ])
  })

  it("activation refusée tant que la configuration manque", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET
    const a = await actions()
    const r = await a.setNewsletterPausedAction(null, pauseForm("0"))
    expect(r?.ok).toBe(false)
    expect(setNewsletterPaused).not.toHaveBeenCalled()
  })

  it("activation puis suspension", async () => {
    const a = await actions()
    expect(await a.setNewsletterPausedAction(null, pauseForm("0"))).toEqual({ ok: true, message: "Envois activés." })
    expect(setNewsletterPaused).toHaveBeenLastCalledWith(false, null)
    expect(await a.setNewsletterPausedAction(null, pauseForm("1"))).toEqual({ ok: true, message: "Envois suspendus." })
    expect(setNewsletterPaused).toHaveBeenLastCalledWith(true, "Suspendu par le super-admin")
  })

  it("chaque action et la page commencent par requireSuperAdmin()", () => {
    const src = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/actions.ts"), "utf8")
    const bodies = src.split(/export async function /).slice(1)
    expect(bodies).toHaveLength(2)
    for (const b of bodies) expect(b.split("\n").slice(0, 6).join("\n")).toContain("await requireSuperAdmin()")
    const page = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/page.tsx"), "utf8")
    expect(page).toContain("await requireSuperAdmin()")
  })

  it("tables newsletter : plateforme, sans companyId ; migration additive, suspendue par défaut", () => {
    const sql = readFileSync(join(process.cwd(), "scripts/l109-newsletter-migration.sql"), "utf8")
    expect(sql).not.toMatch(/\b(DROP|RENAME|ALTER\s+COLUMN)\b/i)
    expect(sql).not.toMatch(/"companyId"/)
    for (const t of ["newsletter_contacts", "newsletter_blocklist", "newsletter_campaigns", "newsletter_deliveries", "newsletter_settings", "newsletter_webhook_events"]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${t}"`)
    }
    expect(sql).toMatch(/"paused" boolean NOT NULL DEFAULT true/)
    expect(sql).toMatch(/UNIQUE \("sendDate"\)/)
    expect(sql).toMatch(/UNIQUE \("campaignId", "email"\)/)
  })
})
