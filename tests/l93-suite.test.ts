import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"

/** L93 — retour à l'invitation après connexion, et aucun lien mort pour le Collaborateur. */
const s = vi.hoisted(() => ({ session: null as null | { user: { id: string } } }))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`)
  },
}))
vi.mock("@/lib/admin", () => ({ getSession: async () => s.session }))
vi.mock("@/lib/auth-client", () => ({ authClient: {} }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({
  saveVisitNoteAction: vi.fn(),
  recordVisitPhotoAction: vi.fn(),
  deleteVisitPhotoAction: vi.fn(),
  setVisitShareAction: vi.fn(),
  finishVisitAction: vi.fn(),
}))

import LoginPage from "@/app/admin/login/page"
import SignupPage from "@/app/admin/signup/page"
import { AdminAuthForm } from "@/components/admin/admin-auth-form"
import { ClientsTable } from "@/components/admin/clients-table"
import { FinishRefusal, VisitFlow } from "@/components/admin/visit/visit-flow"
import { safeInviteSuite } from "@/lib/team/permissions"

const SUITE = "/admin/invitation/Ab_9-xyz"
const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)

describe("L93 — `?suite=` : uniquement une invitation (pas de redirection ouverte)", () => {
  it("accepte le lien d'invitation, refuse tout le reste", () => {
    expect(safeInviteSuite(SUITE)).toBe(SUITE)
    for (const bad of [
      undefined,
      "",
      "/admin",
      "//evil.example",
      "https://evil.example/admin/invitation/abc",
      "/admin/invitation/",
      "/admin/invitation/abc/../../parametres",
      "/admin/invitation/abc?x=1",
      "/admin/invitation/abc\n",
      "/admin/invitation/%2F%2Fevil",
      [SUITE],
    ])
      expect(safeInviteSuite(bad)).toBeNull()
  })

  it("déjà connecté : retour à l'invitation, sinon /admin", async () => {
    s.session = { user: { id: "u1" } }
    for (const Page of [LoginPage, SignupPage]) {
      await expect(Page({ searchParams: Promise.resolve({ suite: SUITE }) })).rejects.toThrow(`REDIRECT:${SUITE}`)
      await expect(Page({ searchParams: Promise.resolve({ suite: "//evil.example" }) })).rejects.toThrow(/REDIRECT:\/admin$/)
    }
    s.session = null
  })

  it("non connecté : la suite passe au formulaire et aux liens entre connexion et inscription", async () => {
    for (const Page of [LoginPage, SignupPage]) {
      const el = await Page({ searchParams: Promise.resolve({ suite: SUITE }) })
      expect((el.props as { suite?: string }).suite).toBe(SUITE)
    }
    const q = `?suite=${encodeURIComponent(SUITE)}`
    expect(render(createElement(AdminAuthForm, { mode: "login", suite: SUITE }))).toContain(`/admin/signup${q}`)
    expect(render(createElement(AdminAuthForm, { mode: "signup", suite: SUITE }))).toContain(`/admin/login${q}`)
    // Connexion, inscription et renvoi de l'e-mail suivent la même destination.
    const src = readFileSync("components/admin/admin-auth-form.tsx", "utf8")
    expect(src).not.toMatch(/callbackURL: "\/admin"|push\("\/admin"\)/)
  })
})

describe("L93 — Collaborateur : aucun lien vers une page fermée", () => {
  const client = {
    key: "c1",
    clientId: 1,
    anchorBookingId: null,
    name: "Camille",
    email: null,
    phone: null,
    bookingsCount: 0,
    reservedCents: 0,
    lastDate: null,
    source: "manual" as const,
  }

  it("liste clients sans « Modifier »", () => {
    expect(render(createElement(ClientsTable, { clients: [client] }))).toContain("/modifier")
    const html = render(createElement(ClientsTable, { clients: [client], canManage: false }))
    expect(html).not.toContain("Modifier")
    expect(html).toContain("/admin/clients/1")
  })

  it("refus d'émission : pas de lien facture ni réglages, mais une consigne", () => {
    const error = "Impossible d'émettre la facture : complétez Paramètres > Facturation."
    const html = render(createElement(FinishRefusal, { error, invoiceId: 4, tenant: null, canManage: false }))
    expect(html).not.toContain("href=")
    expect(html).toContain("gérant")
  })

  it("fin de visite sans migration : pas « encaissez depuis la facture »", () => {
    const props = {
      bookingId: 5,
      companyId: 1,
      tenant: null,
      title: "t",
      status: "confirmed",
      backHref: "/admin/reservations/5",
      photos: [],
      note: "",
      reportReady: false,
      remainingCents: 12000,
      remainingKnown: true,
      paidInFull: false,
      message: "m",
      sameServices: "x",
      canManage: false,
    }
    const html = render(createElement(VisitFlow, props))
    expect(html).not.toContain("depuis la facture")
    expect(html).toContain("gérant")
    const page = readFileSync("app/admin/(dashboard)/reservations/[id]/fin-de-visite/page.tsx", "utf8")
    expect(page).toContain("canManage={canManage}")
    expect(readFileSync("app/admin/(dashboard)/clients/page.tsx", "utf8")).toContain("canManage={canManage}")
  })
})
