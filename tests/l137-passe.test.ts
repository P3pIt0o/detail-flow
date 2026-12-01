import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { DEFAULT_KNOBS, resolveModes } from "@/lib/flow/agent/settings"

/** L137 — cron gardé, publication hebdomadaire selon le réglage, résumé du travail fait. */
const { rows } = vi.hoisted(() => ({ rows: [] as unknown[][] }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: { execute: async () => ({ rows: rows.shift() ?? [] }) }, pool: {} }))

import { runWeeklyPost, type InstagramDeps } from "@/lib/flow/agent/instagram"
import { GET } from "@/app/api/cron/flow-agent/route"

const legacy = { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false, reviewRequestEnabled: false, prospectingAllowed: true }
const settings = (instagram: "auto" | "ask" | "off", paused = false) => ({
  paused,
  autoOfferAnswered: false,
  knobs: { ...DEFAULT_KNOBS },
  modes: { ...resolveModes({}, legacy), instagram },
})
const company = { id: 1, timezone: "Europe/Paris", city: "Annecy" }
// Mercredi (jour de publication par défaut), 10 h.
const clock = { date: "2026-12-09", week: "2026-12-07", weekday: 3, minutes: 600 }
const NOW = new Date("2026-12-09T09:00:00Z")

function deps() {
  const create = vi.fn(async () => ({ ok: true as const, postId: 1, status: "scheduled" as const, scheduledAt: "" }))
  const save = vi.fn(async () => {})
  const read = vi.fn(async () => Buffer.from("x"))
  return { create, save, read, d: { ready: async () => true, media: { read, save }, create } satisfies InstagramDeps }
}
const visit = (pathname: string) => [[], [{ id: 5, photos: [{ kind: "after", pathname }] }]]

beforeEach(() => {
  rows.length = 0
  vi.unstubAllEnvs()
})

describe("L137 — publication de la semaine", () => {
  it("« Flow me demande avant », « Désactivé », pause ou autre jour : rien", async () => {
    for (const s of [settings("ask"), settings("off"), settings("auto", true)]) {
      const x = deps()
      expect(await runWeeklyPost(company, s, clock, NOW, x.d)).toBe(false)
      expect(x.create).not.toHaveBeenCalled()
    }
    const x = deps()
    expect(await runWeeklyPost(company, settings("auto"), { ...clock, weekday: 4 }, NOW, x.d)).toBe(false)
  })

  it("« Flow s'en occupe » : copie la photo « après » de l'entreprise et la programme", async () => {
    rows.push(...visit("visit-photos/company-1/booking-5/a.jpg"))
    const x = deps()
    expect(await runWeeklyPost(company, settings("auto"), clock, NOW, x.d)).toBe(true)
    expect(x.save).toHaveBeenCalledWith("flow-social/company-1-flow-5.jpg", expect.anything())
    expect(x.create).toHaveBeenCalledWith(expect.objectContaining({ companyId: 1 }), expect.objectContaining({ when: "schedule", bookingId: 5 }), NOW)
  })

  it("une publication Flow cette semaine ou une photo d'une autre entreprise : rien n'est lu", async () => {
    rows.push([{ ok: 1 }])
    const x = deps()
    expect(await runWeeklyPost(company, settings("auto"), clock, NOW, x.d)).toBe(false)
    rows.push(...visit("visit-photos/company-2/booking-5/a.jpg"))
    expect(await runWeeklyPost(company, settings("auto"), clock, NOW, x.d)).toBe(false)
    expect(x.read).not.toHaveBeenCalled()
  })
})

describe("L137 — résumé du travail fait", () => {
  const pack = getAgentPack()
  it("phrase et éléments cliquables", () => {
    const d = pack.digest({ contacted: 6, followups: 3, posts: 2, replies: ["Garage Martin"], next: null })
    expect(d.sentence).toBe("Depuis hier, j'ai contacté 6 prospects, relancé 3 clients et programmé 2 publications. Garage Martin vous a répondu.")
    expect(d.items.every((i) => i.href.startsWith("/admin/"))).toBe(true)
  })
  it("rien de fait : la prochaine action du plan", () => {
    const d = pack.digest({ contacted: 0, followups: 0, posts: 0, replies: [], next: "Contacter des garages" })
    expect(d.sentence).toBeNull()
    expect(d.items[0].text).toContain("Contacter des garages")
  })
})

describe("L137 — cron", () => {
  const call = (auth?: string) => GET(new Request("https://x.fr/api/cron/flow-agent", { headers: auth ? { authorization: auth } : {} }))
  it("refuse sans secret configuré ou avec un jeton faux", async () => {
    vi.stubEnv("CRON_SECRET", "")
    expect((await call("Bearer x")).status).toBe(503)
    vi.stubEnv("CRON_SECRET", "abc")
    expect((await call()).status).toBe(401)
    expect((await call("Bearer abd")).status).toBe(401)
  })
  it("sans l'interrupteur ou sans la migration : rien", async () => {
    vi.stubEnv("CRON_SECRET", "abc")
    vi.stubEnv("NOTIFICATIONS_ENABLED", "false")
    expect(await (await call("Bearer abc")).json()).toMatchObject({ ran: false, reason: "disabled" })
    vi.stubEnv("NOTIFICATIONS_ENABLED", "true")
    expect(await (await call("Bearer abc")).json()).toMatchObject({ ran: false, reason: "migration_pending" })
  })
  it("le cron est déclaré", () => {
    expect(readFileSync("vercel.json", "utf8")).toContain("/api/cron/flow-agent")
  })
})
