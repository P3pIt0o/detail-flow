import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync, readdirSync } from "node:fs"

const canUse = vi.fn()
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: (...a: unknown[]) => canUse(...a) }))

import {
  resolveEInvoicing,
  sendInvoiceToPlatform,
  registerCompanyOnPlatform,
  configuredProvider,
  EINVOICING_UPGRADE_MESSAGE,
} from "@/lib/einvoicing"
import { createSuperPdpProvider } from "@/lib/einvoicing/superpdp"

const company = { companyId: 1, legalName: "Atelier", registrationNumber: "123456789" }
const invoice = { companyId: 1, invoiceId: 5, number: "FAC-1", facturX: Buffer.from("x") }

beforeEach(() => {
  canUse.mockReset()
  vi.stubEnv("EINVOICING_PROVIDER", "")
})
afterEach(() => vi.unstubAllEnvs())

describe("L107 — facturation électronique : fournisseur", () => {
  it("compte gratuit : ni inscription ni envoi, et le fournisseur n'est pas appelé", async () => {
    canUse.mockResolvedValue(false)
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    expect(await registerCompanyOnPlatform("FR", company)).toEqual({ ok: false, error: EINVOICING_UPGRADE_MESSAGE })
    expect(await sendInvoiceToPlatform("FR", invoice)).toEqual({ ok: false, error: EINVOICING_UPGRADE_MESSAGE })
    expect(canUse).toHaveBeenCalledWith(1, "e_invoicing")
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it("abonné : SUPER PDP par défaut ; sans configuration → erreur claire, sans réseau", async () => {
    canUse.mockResolvedValue(true)
    const r = await resolveEInvoicing(1, "FR")
    expect(r.ok && r.provider.id).toBe("superpdp")
    vi.stubEnv("SUPERPDP_API_URL", "")
    vi.stubEnv("SUPERPDP_API_KEY", "")
    const res = await sendInvoiceToPlatform("FR", invoice)
    expect(res.ok).toBe(false)
  })

  it("la Suisse est ignorée, même pour un abonné", async () => {
    canUse.mockResolvedValue(true)
    const r = await resolveEInvoicing(1, "CH")
    expect(r.ok).toBe(false)
    expect(canUse).not.toHaveBeenCalled()
  })

  it("EINVOICING_PROVIDER=none éteint ; iopole est un squelette vide", async () => {
    canUse.mockResolvedValue(true)
    expect(configuredProvider("none")).toBeNull()
    vi.stubEnv("EINVOICING_PROVIDER", "none")
    expect((await resolveEInvoicing(1, "FR")).ok).toBe(false)
    vi.stubEnv("EINVOICING_PROVIDER", "iopole")
    const r = await resolveEInvoicing(1, "FR")
    expect(r.ok && r.provider.id).toBe("iopole")
    expect(r.ok && (await r.provider.sendInvoice(invoice)).ok).toBe(false)
  })

  it("SUPER PDP appelle uniquement l'URL configurée, avec la clé et une clé d'idempotence", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ externalId: "e1" }), { status: 200 }))
    const p = createSuperPdpProvider({ url: "https://sandbox.example.test/", key: "k", fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(await p.sendInvoice(invoice)).toEqual({ ok: true, externalId: "e1" })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://sandbox.example.test/invoices")
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("invoice-1-5")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k")
  })

  it("aucune clé ni URL en dur ; variables documentées", () => {
    for (const f of readdirSync("lib/einvoicing")) {
      expect(readFileSync(`lib/einvoicing/${f}`, "utf8")).not.toMatch(/https?:\/\/(?!sandbox)[a-z0-9.-]+\.[a-z]{2,}|sk_|Bearer [A-Za-z0-9]{8,}/)
    }
    const env = readFileSync(".env.example", "utf8")
    for (const v of ["EINVOICING_PROVIDER", "SUPERPDP_API_URL", "SUPERPDP_API_KEY", "IOPOLE_API_URL", "IOPOLE_API_KEY"]) {
      expect(env).toContain(v)
    }
  })
})
