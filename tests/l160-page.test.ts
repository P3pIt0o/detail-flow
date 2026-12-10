import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({
  saveVisitNoteAction: vi.fn(),
  recordVisitPhotoAction: vi.fn(),
  deleteVisitPhotoAction: vi.fn(),
  finishVisitAction: vi.fn(),
  setVisitShareAction: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ name: "Atelier Exemple" }] }) }) }) } }))
vi.mock("@/lib/visits/share", () => ({ readShareToken: () => ({ companyId: 1, bookingId: 11 }) }))
vi.mock("@/lib/visits/store", () => ({
  sharedVisitPhotos: async () => [
    { kind: "before", pathname: "visit-photos/company-1/booking-11/before-x.jpg" },
    { kind: "after", pathname: "visit-photos/company-1/booking-11/after-y.jpg" },
  ],
}))

import VisitPhotosPage from "@/app/(site)/photos-visite/page"
import { VisitFlow } from "@/components/admin/visit/visit-flow"
import { visitShareNotice } from "@/lib/visits/rules"

describe("L160 — fiche réservation", () => {
  // Page serveur à nombreuses dépendances : on vérifie son texte dans la source.
  const source = readFileSync("app/admin/(dashboard)/reservations/[id]/page.tsx", "utf8")

  it("ne prétend plus que rien n'est jamais envoyé au client", () => {
    expect(source).not.toContain("Interne : jamais envoyé au client.")
    expect(source).toContain("Compte rendu interne. Les photos ne sont envoyées au client que si vous activez l&apos;envoi.")
  })
})

describe("L160 — page client", () => {
  it("Avant et Après côte à côte dès le mobile", async () => {
    const html = renderToStaticMarkup(await VisitPhotosPage({ searchParams: Promise.resolve({ t: "abc" }) }))
    expect(html).toMatch(/class="[^"]*(?<![:\w-])grid-cols-2[^"]*"><section/)
    expect(html).not.toContain("sm:grid-cols-2")
    expect(html.indexOf(">Avant<")).toBeLessThan(html.indexOf(">Après<"))
  })
})

describe("L160 — message d'envoi selon le moment de la fin de visite", () => {
  const notice = (over: Partial<Parameters<typeof visitShareNotice>[0]>) =>
    visitShareNotice({ send: true, completed: true, openedCompleted: false, sentAtFinish: null, ...over })

  it("terminer puis rafraîchir : le lien est annoncé joint, jamais « pas envoyé »", () => {
    const text = notice({ sentAtFinish: true })
    expect(text).toContain("joint à l'e-mail de fin de prestation")
    expect(text).not.toContain("pas")
  })
  it("terminée sans lien (envoi activé après coup) : l'e-mail n'est pas renvoyé", () => {
    expect(notice({ sentAtFinish: false })).toContain("n'a pas été joint")
  })
  it("visite rouverte : aucune affirmation sur l'e-mail déjà parti", () => {
    const text = notice({ openedCompleted: true })
    expect(text).toContain("ne renvoie pas l'e-mail de fin de prestation")
    expect(text).not.toContain("n'a pas été joint")
  })
  it("interrupteur coupé ou visite non terminée : aucun message", () => {
    expect(notice({ send: false, sentAtFinish: true })).toBeNull()
    expect(notice({ completed: false })).toBeNull()
  })
  it("l'écran retient l'envoi avant de rafraîchir, aussi quand l'encaissement échoue", () => {
    const flow = readFileSync("components/admin/visit/visit-flow.tsx", "utf8")
    expect(flow).toMatch(/if \(p\.status !== "completed" && \(r\.ok \|\| r\.completed\)\) setSentAtFinish\(sendPhotos && photos\.length > 0\)\s+if \(!r\.ok\)/)
  })
})

describe("L160 — visite déjà terminée", () => {
  it("aucun envoi promis", () => {
    const html = renderToStaticMarkup(
      createElement(VisitFlow, {
        bookingId: 11, companyId: 1, tenant: null, title: "T", status: "completed", backHref: "/x", photos: [], note: "",
        reportReady: true, remainingCents: 0, remainingKnown: true, paidInFull: false, message: "m", sameServices: "",
        shareReady: true, sendPhotos: true,
      }),
    )
    expect(html).not.toContain("le lien partira")
    expect(html).toContain("ne renvoie pas")
  })
})
