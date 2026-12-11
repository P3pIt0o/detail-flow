import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync, readdirSync } from "node:fs"

const canUse = vi.fn()
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: (...a: unknown[]) => canUse(...a) }))

import {
  resolveEInvoicing,
  sendInvoiceToPlatform,
  registerCompanyOnPlatform,
  receiveInvoicesFromPlatform,
  getPlatformInvoiceStatus,
  configuredProvider,
  EINVOICING_UPGRADE_MESSAGE,
} from "@/lib/einvoicing"
import { NOT_AVAILABLE } from "@/lib/einvoicing/provider"

const company = { companyId: 1, legalName: "Atelier", registrationNumber: "123456789" }
const invoice = { companyId: 1, invoiceId: 5, number: "FAC-1", facturX: Buffer.from("x") }

let fetchSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  canUse.mockReset()
  vi.stubEnv("EINVOICING_PROVIDER", "")
  fetchSpy = vi.spyOn(globalThis, "fetch")
})
afterEach(() => {
  fetchSpy.mockRestore()
  vi.unstubAllEnvs()
})

describe("L107 — facturation électronique : fournisseur", () => {
  it("compte gratuit : ni inscription ni envoi", async () => {
    canUse.mockResolvedValue(false)
    expect(await registerCompanyOnPlatform("FR", company)).toEqual({ ok: false, error: EINVOICING_UPGRADE_MESSAGE })
    expect(await sendInvoiceToPlatform("FR", invoice)).toEqual({ ok: false, error: EINVOICING_UPGRADE_MESSAGE })
    expect(canUse).toHaveBeenCalledWith(1, "e_invoicing")
  })

  it.each(["superpdp", "iopole"])("abonné, %s : « non disponible » partout, aucun appel réseau", async (name) => {
    canUse.mockResolvedValue(true)
    vi.stubEnv("EINVOICING_PROVIDER", name)
    const r = await resolveEInvoicing(1, "FR")
    expect(r.ok && r.provider.id).toBe(name)
    const refused = { ok: false, error: NOT_AVAILABLE }
    expect(await registerCompanyOnPlatform("FR", company)).toEqual(refused)
    expect(await sendInvoiceToPlatform("FR", invoice)).toEqual(refused)
    expect(await receiveInvoicesFromPlatform(1, "FR")).toEqual(refused)
    expect(await getPlatformInvoiceStatus(1, "FR", "e1")).toEqual(refused)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("SUPER PDP par défaut", () => {
    expect(configuredProvider("")?.id).toBe("superpdp")
  })

  it("la Suisse est ignorée, même pour un abonné", async () => {
    canUse.mockResolvedValue(true)
    expect((await resolveEInvoicing(1, "CH")).ok).toBe(false)
    expect(canUse).not.toHaveBeenCalled()
  })

  it("EINVOICING_PROVIDER=none éteint", async () => {
    canUse.mockResolvedValue(true)
    vi.stubEnv("EINVOICING_PROVIDER", "none")
    expect(configuredProvider("none")).toBeNull()
    expect((await resolveEInvoicing(1, "FR")).ok).toBe(false)
  })

  it("aucune adresse, clé ni appel réseau dans le socle ; variable documentée", () => {
    for (const f of readdirSync("lib/einvoicing")) {
      expect(readFileSync(`lib/einvoicing/${f}`, "utf8")).not.toMatch(/https?:\/\/|fetch\(|sk_|Bearer|_API_(URL|KEY)/)
    }
    const env = readFileSync(".env.example", "utf8")
    expect(env).toContain("EINVOICING_PROVIDER")
    expect(env).not.toMatch(/SUPERPDP_|IOPOLE_/)
  })
})
