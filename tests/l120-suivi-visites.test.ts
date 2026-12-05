import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { NextRequest } from "next/server"

/**
 * L120 — comptage des visites : chaîne réelle middleware → /api/track, puis
 * tracker client. Base, session et écriture des statistiques sont simulées.
 */
const A = { id: 1, slug: "garage-a", status: "ACTIVE" }
const B = { id: 2, slug: "garage-b", status: "ACTIVE" }
const SPIRIT = { id: 3, slug: "spirit-acs", status: "ACTIVE" }
const CLEANYZER = { id: 4, slug: "cleanyzer", status: "ACTIVE" }

const { st } = vi.hoisted(() => ({
  st: {
    headers: new Headers(),
    userId: null as string | null,
    members: [] as { userId: string; companyId: number }[],
    superAdmins: [] as string[],
    pageViews: [] as number[],
    bookingClicks: [] as number[],
    effects: [] as (() => void | (() => void))[],
  },
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => st.headers }))
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: async () => (st.userId ? { user: { id: st.userId } } : null) } },
}))
vi.mock("drizzle-orm", async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  eq: (col: string, value: unknown) => [[col, value]],
  and: (...conds: [string, unknown][][]) => conds.flat(),
}))
vi.mock("@/lib/db/schema", () => ({
  companies: { __t: "companies", slug: "slug" },
  companyMembers: { __t: "members", userId: "userId", companyId: "companyId" },
  user: { __t: "user", id: "id", superAdmin: "superAdmin" },
}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: (table: { __t: string }) => ({
        where: (conds: [string, unknown][]) => ({
          limit: async () => {
            const rows: Record<string, unknown>[] =
              table.__t === "companies"
                ? [A, B, SPIRIT, CLEANYZER]
                : table.__t === "members"
                  ? st.members
                  : st.superAdmins.map((id) => ({ id, superAdmin: true }))
            return rows.filter((r) => conds.every(([c, v]) => r[c] === v))
          },
        }),
      }),
    }),
  },
}))
vi.mock("@/lib/analytics/queries", () => ({
  recordPageView: async (id: number) => void st.pageViews.push(id),
  recordBookingClick: async (id: number) => void st.bookingClicks.push(id),
}))
vi.mock("react", async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  useEffect: (fn: () => void) => void st.effects.push(fn),
}))
vi.mock("next/navigation", () => ({ usePathname: () => "/", notFound: () => {} }))

import { middleware } from "@/middleware"
import { POST } from "@/app/api/track/route"
import { SiteTracker } from "@/components/site/site-tracker"

const BROWSER = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"

/** Passe l'appel de tracking par le vrai middleware puis par la vraie route. */
async function track(url: string, opts: { ua?: string; event?: string } = {}) {
  const ua = opts.ua ?? BROWSER
  const req = new NextRequest(url, { headers: { host: new URL(url).host, "user-agent": ua } })
  const mw = middleware(req)
  st.headers = new Headers({
    "x-tenant-slug": mw.headers.get("x-middleware-request-x-tenant-slug") ?? "",
  })
  const res = await POST(
    new NextRequest(url, {
      method: "POST",
      headers: { "user-agent": ua, "content-type": "application/json" },
      body: JSON.stringify({ visitorId: "v1", event: opts.event ?? "pageview" }),
    }),
  )
  expect(res.status).toBe(204)
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
  vi.stubEnv("VERCEL_ENV", "production")
  vi.spyOn(console, "warn").mockImplementation(() => {})
  st.userId = null
  st.members = []
  st.superAdmins = []
  st.pageViews = []
  st.bookingClicks = []
  st.effects = []
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** Monte le tracker sur une page donnée et renvoie les URL appelées. */
function mountTracker(pageUrl: string, slug: string, session = new Map<string, string>()): string[] {
  vi.useFakeTimers()
  const calls: string[] = []
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v),
  })
  vi.stubGlobal("window", { location: new URL(pageUrl) })
  vi.stubGlobal("localStorage", { getItem: () => "v1", setItem: () => {} })
  vi.stubGlobal("fetch", (url: string) => {
    calls.push(url)
    return Promise.resolve()
  })
  SiteTracker({ tenant: slug })
  for (const effect of st.effects) effect()
  vi.runAllTimers()
  return calls
}

describe("tracker : le tenant résolu côté serveur est toujours transmis", () => {
  it.each([
    ["sous-domaine", "https://garage-a.detailflow.fr/"],
    ["?tenant=", "https://www.detailflow.fr/?tenant=garage-a"],
    ["/p/<slug>", "https://www.detailflow.fr/p/garage-a"],
    ["domaine personnalisé", "https://www.cleanyzer.fr/tarifs"],
    ["embed", "https://www.detailflow.fr/p/garage-a/reservation?embed=1"],
  ])("%s", (_type, pageUrl) => {
    expect(mountTracker(pageUrl, "garage-a")).toEqual(["/api/track?tenant=garage-a"])
  })

  it("le slug du serveur prime sur un ?tenant= saisi dans l'URL", () => {
    expect(mountTracker("https://www.detailflow.fr/p/garage-a?tenant=garage-b", "garage-a")).toEqual([
      "/api/track?tenant=garage-a",
    ])
  })

  it("aperçu de l'admin (?preview=) → aucun appel", () => {
    expect(mountTracker("https://www.detailflow.fr/?tenant=garage-a&preview=0", "garage-a")).toEqual([])
  })

  it("aperçu de l'admin : un lien interne qui perd ?preview= n'est pas compté non plus", () => {
    const session = new Map<string, string>()
    expect(mountTracker("https://www.detailflow.fr/p/garage-a?preview=1", "garage-a", session)).toEqual([])
    expect(mountTracker("https://www.detailflow.fr/p/garage-a/tarifs", "garage-a", session)).toEqual([])
  })

  it("le layout (site) passe le slug du tenant aux deux montages du tracker", () => {
    const src = readFileSync(join(process.cwd(), "app/(site)/layout.tsx"), "utf8")
    expect(src.match(/\{tenant && <SiteTracker tenant=\{tenant\.slug\} \/>\}/g)).toHaveLength(2)
  })
})

describe("/api/track : chaque type de site est compté pour le bon tenant", () => {
  it.each([
    ["sous-domaine", "https://garage-a.detailflow.fr/api/track?tenant=garage-a", A.id],
    ["?tenant= (aussi /p/<slug>, sur mesure sans domaine, embed)", "https://www.detailflow.fr/api/track?tenant=garage-a", A.id],
    ["domaine nu sans www", "https://detailflow.fr/api/track?tenant=garage-a", A.id],
    ["spiritacs.com", "https://spiritacs.com/api/track?tenant=spirit-acs", SPIRIT.id],
    ["www.spiritacs.com", "https://www.spiritacs.com/api/track?tenant=spirit-acs", SPIRIT.id],
    ["cleanyzer.fr", "https://cleanyzer.fr/api/track?tenant=cleanyzer", CLEANYZER.id],
    ["www.cleanyzer.fr", "https://www.cleanyzer.fr/api/track?tenant=cleanyzer", CLEANYZER.id],
  ])("%s", async (_type, url, id) => {
    await track(url)
    expect(st.pageViews).toEqual([id])
  })

  it.each([
    ["domaine personnalisé", "https://www.cleanyzer.fr/api/track?tenant=garage-b", CLEANYZER.id],
    ["sous-domaine", "https://garage-a.detailflow.fr/api/track?tenant=garage-b", A.id],
  ])("%s : un paramètre forgé ne change pas l'entreprise", async (_type, url, id) => {
    await track(url)
    expect(st.pageViews).toEqual([id])
  })
})

describe("/api/track : visites exclues", () => {
  const url = "https://www.detailflow.fr/api/track?tenant=garage-a"

  it.each(["pageview", "booking_click"])("membre de l'entreprise connecté (%s) → non compté", async (event) => {
    st.userId = "u-a"
    st.members = [{ userId: "u-a", companyId: A.id }]
    await track(url, { event })
    expect(st.pageViews).toEqual([])
    expect(st.bookingClicks).toEqual([])
  })

  it("super-admin connecté → non compté", async () => {
    st.userId = "u-root"
    st.superAdmins = ["u-root"]
    await track(url)
    expect(st.pageViews).toEqual([])
  })

  it("membre du tenant B sur le site de A → compté pour A, jamais pour B", async () => {
    st.userId = "u-b"
    st.members = [{ userId: "u-b", companyId: B.id }]
    await track(url)
    expect(st.pageViews).toEqual([A.id])
  })

  it.each(["preview", "development", ""])("VERCEL_ENV=%j → rien n'est écrit", async (env) => {
    vi.stubEnv("VERCEL_ENV", env)
    await track(url)
    await track(url, { event: "booking_click" })
    expect(st.pageViews).toEqual([])
    expect(st.bookingClicks).toEqual([])
  })

  it.each([
    "WhatsApp/2.23.20.0 A",
    "Slack-ImgProxy (+https://api.slack.com/robots)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "TelegramBot (like TwitterBot)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15 (Applebot/0.1)",
  ])("robot %s → non compté", async (ua) => {
    await track(url, { ua })
    expect(st.pageViews).toEqual([])
  })
})

describe("L120 — libellé de l'entonnoir", () => {
  it("dit « Visiteurs » (somme par jour), pas « Visiteurs uniques »", () => {
    const src = readFileSync(join(process.cwd(), "components/admin/analyse/conversion-funnel.tsx"), "utf8")
    expect(src).toContain('label: "Visiteurs"')
    expect(src).not.toContain("Visiteurs uniques")
    expect(src).toContain("compte une fois par jour")
  })
})
