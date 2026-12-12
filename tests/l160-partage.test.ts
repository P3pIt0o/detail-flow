import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import * as schema from "@/lib/db/schema"

/**
 * L160 — envoi de l'avant / après au client sur une vraie base en mémoire (migrations
 * L105 + L160 rejouées) : rien sans l'interrupteur, lien signé limité dans le temps, et
 * l'entreprise B ne lit ni ne modifie rien de l'entreprise A.
 */
const h = vi.hoisted(() => ({ db: null as unknown, tenantId: 1 }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: h.tenantId }, role: "OWNER", user: { id: "u1" }, isSuperAdmin: false }),
}))
vi.mock("@vercel/blob", () => ({
  del: async () => {},
  get: async () => ({ statusCode: 200, stream: new Blob(["img"]).stream(), blob: { contentType: "image/jpeg" } }),
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/invoice/actions", () => ({ createInvoiceFromBooking: vi.fn(), issueInvoice: vi.fn(), addInvoicePayment: vi.fn() }))

import { NextRequest } from "next/server"
import {
  getShareDefault,
  getVisitShareChoice,
  setShareDefault,
  setVisitShareChoice,
  sharedVisitPhotos,
  visitReportsFor,
  visitShareReady,
  getVisitReport,
  saveVisitNote,
} from "@/lib/visits/store"
import { buildVisitShareUrl, makeShareToken, readShareToken, SHARE_TTL_SECONDS, visitShareLink } from "@/lib/visits/share"
import { GET as publicPhoto } from "@/app/api/visit-photo/media/route"
import { finishVisitAction, setVisitShareAction } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"

const SECRET = "secret-de-test-l160"
const sql105 = readFileSync(join(process.cwd(), "scripts/l105-visit-reports-migration.sql"), "utf8")
const sql160 = readFileSync(join(process.cwd(), "scripts/l160-visit-photos-share-migration.sql"), "utf8")
const A = 1
const B = 2
const BK_A = 11
const BK_A2 = 12
const BK_B = 22
const path = (c: number, b: number, n = "before-x.jpg") => `visit-photos/company-${c}/booking-${b}/${n}`
let pg: PGlite

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = SECRET
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detailflow.fr"
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    INSERT INTO companies (name) VALUES ('A'), ('B');
    CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int NOT NULL, status text NOT NULL, "isDemoData" boolean NOT NULL DEFAULT false);
    INSERT INTO bookings VALUES (${BK_A}, ${A}, 'completed', false), (${BK_A2}, ${A}, 'completed', false), (${BK_B}, ${B}, 'completed', false);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int NOT NULL);
    INSERT INTO settings ("companyId") VALUES (${A}), (${B});
  `)
  h.db = drizzle(pg, { schema })
})

beforeEach(() => {
  h.tenantId = A
})

describe("L160 — avant la migration", () => {
  it("rien n'est partagé et le compte rendu continue de fonctionner", async () => {
    await pg.exec(sql105)
    expect(await visitShareReady()).toBe(false)
    expect(await saveVisitNote(A, BK_A, "RAS")).toBe(true)
    expect((await getVisitReport(A, BK_A))?.note).toBe("RAS")
    expect(await getVisitShareChoice(A, BK_A)).toBeNull()
    expect(await getShareDefault(A)).toBe(false)
    expect(await setVisitShareChoice(A, BK_A, true)).toBe(false)
    expect(await sharedVisitPhotos(A, BK_A)).toEqual([])
  })
})

describe("L160 — envoi au client", () => {
  beforeAll(async () => {
    await pg.exec(sql160)
    await pg.exec(sql160)
    for (const [c, b] of [[A, BK_A], [A, BK_A2], [B, BK_B]] as const) {
      await pg.query(
        `INSERT INTO visit_reports ("companyId", "bookingId", photos) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT ("companyId", "bookingId") DO UPDATE SET photos = $3::jsonb`,
        [c, b, JSON.stringify([{ kind: "before", pathname: path(c, b) }])],
      )
    }
  })

  it("interrupteur désactivé par défaut : aucune photo, aucun lien", async () => {
    expect(await visitShareReady()).toBe(true)
    expect(await getVisitShareChoice(A, BK_A)).toBeNull()
    expect(await sharedVisitPhotos(A, BK_A)).toEqual([])
    expect(await visitShareLink(A, BK_A, "atelier-a")).toBeNull()
  })

  it("activé : le lien existe et porte le jeton signé ; désactivé ensuite : plus rien", async () => {
    expect(await setVisitShareChoice(A, BK_A, true)).toBe(true)
    const url = await visitShareLink(A, BK_A, "atelier-a")
    expect(url).toMatch(/^https:\/\/.+\/photos-visite\?t=/)
    const token = new URL(url!).searchParams.get("t")!
    expect(readShareToken(token, SECRET, new Date())).toEqual({ companyId: A, bookingId: BK_A })
    expect((await publicPhoto(req(token, path(A, BK_A)))).status).toBe(200)
    await setVisitShareChoice(A, BK_A, false)
    expect((await publicPhoto(req(token, path(A, BK_A)))).status).toBe(404)
    expect(await visitShareLink(A, BK_A, "atelier-a")).toBeNull()
  })

  it("lien expiré, falsifié, ou photo d'une autre visite / entreprise : refusé", async () => {
    await setVisitShareChoice(A, BK_A, true)
    await setVisitShareChoice(A, BK_A2, true)
    await setVisitShareChoice(B, BK_B, true)
    const now = Math.floor(Date.now() / 1000)
    const ok = makeShareToken(A, BK_A, now + 60, SECRET)
    expect((await publicPhoto(req(ok, path(A, BK_A)))).status).toBe(200)
    const expired = makeShareToken(A, BK_A, now - 1, SECRET)
    const [, , exp, sig] = ok.split(".")
    for (const [token, p] of [
      [expired, path(A, BK_A)],
      [`${A}.${BK_A2}.${exp}.${sig}`, path(A, BK_A2)],
      [`${B}.${BK_B}.${exp}.${sig}`, path(B, BK_B)],
      [makeShareToken(A, BK_A, now + 60, "autre-secret"), path(A, BK_A)],
      [ok, path(A, BK_A2)],
      [ok, path(B, BK_B)],
      [ok, path(A, BK_A, "inconnue.jpg")],
      ["", path(A, BK_A)],
    ]) {
      expect((await publicPhoto(req(token, p))).status).toBe(404)
    }
    // Un jeton « B » ne donne jamais accès à une visite de A, même signé.
    expect(await sharedVisitPhotos(B, BK_A)).toEqual([])
  })

  it("le lien dure 30 jours et n'est pas construit sans secret", () => {
    expect(SHARE_TTL_SECONDS).toBe(30 * 86_400)
    const now = new Date()
    const token = new URL(buildVisitShareUrl(A, BK_A, "atelier-a", now)!).searchParams.get("t")!
    expect(readShareToken(token, SECRET, new Date(now.getTime() + (SHARE_TTL_SECONDS - 60) * 1000))).not.toBeNull()
    expect(readShareToken(token, SECRET, new Date(now.getTime() + (SHARE_TTL_SECONDS + 60) * 1000))).toBeNull()
    expect(readShareToken(token, "", now)).toBeNull()
  })

  it("tenant B : ne lit ni n'active l'envoi d'une visite de A", async () => {
    await setVisitShareChoice(A, BK_A, false)
    h.tenantId = B
    expect((await setVisitShareAction(BK_A, true)).ok).toBe(false)
    expect((await finishVisitAction({ bookingId: BK_A, collect: null, sendPhotos: true })).ok).toBe(false)
    expect(await getVisitShareChoice(A, BK_A)).toBe(false)
    expect(await visitReportsFor(B, [BK_A, BK_A2])).toEqual(new Map())
    expect((await visitReportsFor(A, [BK_A])).get(BK_A)?.photos).toHaveLength(1)
  })

  it("fin de visite : le choix affiché est enregistré avant l'e-mail", async () => {
    await setVisitShareChoice(A, BK_A, false)
    expect((await finishVisitAction({ bookingId: BK_A, collect: null, sendPhotos: true })).ok).toBe(true)
    expect(await getVisitShareChoice(A, BK_A)).toBe(true)
    expect((await setVisitShareAction(BK_A, false)).ok).toBe(true)
    expect(await getVisitShareChoice(A, BK_A)).toBe(false)
  })

  it("réglage par défaut : propre à l'entreprise", async () => {
    expect(await setShareDefault(A, true)).toBe(true)
    expect(await getShareDefault(A)).toBe(true)
    expect(await getShareDefault(B)).toBe(false)
  })
})

function req(token: string, p: string) {
  return new NextRequest(`https://detailflow.fr/api/visit-photo/media?t=${encodeURIComponent(token)}&p=${encodeURIComponent(p)}`)
}
