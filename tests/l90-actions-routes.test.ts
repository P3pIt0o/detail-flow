import { describe, it, expect, vi, beforeEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({
  requireCompanyMember: vi.fn(),
  previewCampaign: vi.fn(),
  createCampaign: vi.fn(),
  cancelScheduledCampaign: vi.fn(),
  resolveSignedRecipient: vi.fn(),
  unsubscribeSigned: vi.fn(),
  recordClickSigned: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: m.requireCompanyMember }))
vi.mock("@/lib/campaigns/engine", () => ({ previewCampaign: m.previewCampaign, createCampaign: m.createCampaign }))
vi.mock("@/lib/campaigns/store", () => ({
  createPorts: () => ({}),
  cancelScheduledCampaign: m.cancelScheduledCampaign,
  resolveSignedRecipient: m.resolveSignedRecipient,
  unsubscribeSigned: m.unsubscribeSigned,
  recordClickSigned: m.recordClickSigned,
}))

import {
  previewCampaignAction,
  createCampaignAction,
  cancelCampaignAction,
} from "@/app/admin/(dashboard)/clients/campagnes/actions"
import { GET as unsubGET, POST as unsubPOST } from "@/app/api/campaigns/desinscription/route"
import { GET as clickGET } from "@/app/api/campaigns/lien/route"

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  m.requireCompanyMember.mockResolvedValue({ tenant: { id: 7 }, user: { id: "u-owner" }, role: "OWNER" })
})

describe("L90 — actions serveur", () => {
  it("propriétaire ou administrateur uniquement", async () => {
    m.previewCampaign.mockResolvedValue({ ok: false, error: "x" })
    await previewCampaignAction({})
    expect(m.requireCompanyMember).toHaveBeenCalledWith(["OWNER", "ADMIN"])
  })

  it("le tenant vient du contexte serveur ; un companyId envoyé est ignoré", async () => {
    m.createCampaign.mockResolvedValue({ ok: true, campaignId: 1, recipients: 2, scheduled: false })
    await createCampaignAction({ companyId: 999, segment: "all", channel: "email", body: "x", subject: "y", sendMode: "now" })
    const [companyId, userId, draft] = m.createCampaign.mock.calls[0]
    expect(companyId).toBe(7)
    expect(userId).toBe("u-owner")
    expect(draft).not.toHaveProperty("companyId")
  })

  it("annulation : id invalide refusé ; campagne d'un autre tenant ou déjà partie = refus", async () => {
    expect(await cancelCampaignAction("abc")).toEqual({ ok: false, error: "Campagne introuvable." })
    m.cancelScheduledCampaign.mockResolvedValue(false)
    expect(await cancelCampaignAction(12)).toEqual({ ok: false, error: "Cette campagne ne peut plus être annulée." })
    expect(m.cancelScheduledCampaign).toHaveBeenCalledWith(7, 12)
  })

  it("erreur inattendue : message générique, jamais de détail technique", async () => {
    m.createCampaign.mockRejectedValue(new Error("relation does not exist"))
    const r = await createCampaignAction({})
    expect(r).toEqual({ ok: false, error: "Une erreur est survenue. Réessayez dans un instant." })
  })
})

describe("L90 — route de désinscription", () => {
  const url = "https://www.detailflow.fr/api/campaigns/desinscription?r=AbCdEfGhIjKlMnOp&t=tok"

  it("GET : page de confirmation, aucune écriture", async () => {
    m.resolveSignedRecipient.mockResolvedValue({ id: 1, companyId: 7, email: "a@ex.fr", phone: null })
    const res = await unsubGET(new Request(url))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<form method="post"')
    expect(m.unsubscribeSigned).not.toHaveBeenCalled()
    expect(m.resolveSignedRecipient).toHaveBeenCalledWith("u", "AbCdEfGhIjKlMnOp", "tok")
  })

  it("GET jeton faux : 400", async () => {
    m.resolveSignedRecipient.mockResolvedValue(null)
    expect((await unsubGET(new Request(url))).status).toBe(400)
  })

  it("POST : enregistre et confirme (nom échappé)", async () => {
    m.unsubscribeSigned.mockResolvedValue({ ok: true, companyName: "Lavage <b>" })
    const res = await unsubPOST(new Request(url, { method: "POST" }))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain("Lavage &lt;b&gt;")
    expect(m.unsubscribeSigned).toHaveBeenCalledWith("AbCdEfGhIjKlMnOp", "tok")
  })

  it("POST jeton faux : 400", async () => {
    m.unsubscribeSigned.mockResolvedValue({ ok: false })
    expect((await unsubPOST(new Request(url, { method: "POST" }))).status).toBe(400)
  })
})

describe("L90 — route de clic", () => {
  it("valide : redirection vers l'URL calculée par le serveur", async () => {
    m.recordClickSigned.mockResolvedValue("https://www.detailflow.fr/reservation?tenant=a")
    const res = await clickGET(new Request("https://x.fr/api/campaigns/lien?r=AbCdEfGhIjKlMnOp&t=tok&next=https://evil.example"))
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("https://www.detailflow.fr/reservation?tenant=a")
  })

  it("invalide : 404, pas de redirection", async () => {
    m.recordClickSigned.mockResolvedValue(null)
    const res = await clickGET(new Request("https://x.fr/api/campaigns/lien?r=x&t=y"))
    expect(res.status).toBe(404)
    expect(res.headers.get("location")).toBeNull()
  })
})

describe("L90 — migration", () => {
  const sql = readFileSync(join(process.cwd(), "scripts/l90-campagnes-migration.sql"), "utf8")
  const code = sql.replace(/--.*$/gm, "")

  it("additive et idempotente", () => {
    expect(code).not.toMatch(/\b(DROP|RENAME|TRUNCATE)\b/i)
    expect(code.replace(/ON DELETE CASCADE/g, "")).not.toMatch(/\bDELETE\b/i)
    expect(code).not.toMatch(/ALTER\s+TABLE/i)
    const creates = code.match(/CREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\b/gi) ?? []
    const idempotent = code.match(/CREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\b/gi) ?? []
    expect(creates.length).toBeGreaterThan(0)
    expect(idempotent.length).toBe(creates.length)
  })

  it("chaque table porte companyId et les index uniques attendus existent", () => {
    for (const t of ["client_campaigns", "client_campaign_recipients", "client_campaign_unsubscribes"]) {
      const block = code.split(new RegExp(`CREATE TABLE IF NOT EXISTS ${t} \\(`))[1]?.split(");")[0] ?? ""
      expect(block).toContain('"companyId" INTEGER NOT NULL REFERENCES companies(id)')
    }
    for (const idx of ["client_campaign_recipients_ref_key", "client_campaign_recipients_contact_key", "client_campaign_unsubscribes_key"]) {
      expect(code).toMatch(new RegExp(`CREATE UNIQUE INDEX IF NOT EXISTS ${idx}\\b`))
    }
  })
})
