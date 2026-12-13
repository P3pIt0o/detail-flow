// L169 — Le vrai store.ts sur PostgreSQL en mémoire (PGlite) et le panneau super-admin. Aucune base réelle.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

const holder = vi.hoisted(() => ({ db: null as unknown }))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("@/app/super-admin/nouveautes/actions", () => ({
  cancelCampaignAction: vi.fn(),
  createCampaignAction: vi.fn(),
  importNewsletterContactsAction: vi.fn(),
  setNewsletterPausedAction: vi.fn(),
}))

import { findCampaignConflict, listNewsletterJournal, newsletterStore } from "@/lib/newsletter/store"
import { NewsletterPanel, type NewsletterPanelData } from "@/components/super-admin/newsletter-panel"

const pg = new PGlite()

beforeAll(async () => {
  for (const f of ["l109-newsletter-migration", "l109-newsletter-tickets-migration", "l169-conseils-campagnes-migration"]) {
    await pg.exec(readFileSync(join(process.cwd(), "scripts", `${f}.sql`), "utf8"))
  }
  holder.db = drizzle(pg)
  await pg.exec(`
    INSERT INTO "newsletter_campaigns" ("id","sendDate","subject","newsIds","items") VALUES
      (1,'2026-11-30','a','[]','[]'), (2,'2026-12-01','b','[]','[]');
    INSERT INTO "newsletter_deliveries" ("campaignId","email","dayKey","status","part2SentAt") VALUES
      (1,'a@x.fr','2026-11-30','sent',now()), (2,'a@x.fr','2026-12-01','failed',NULL), (2,'b@x.fr','2026-12-01','sent',NULL);
    INSERT INTO "newsletter_scheduled_campaigns" ("subject","body","ctaLabel","ctaHref","sendOn","status") VALUES
      ('tard','b','Go','/admin','2026-12-10','scheduled'),
      ('tot','b','Go','/admin','2026-12-04','scheduled'),
      ('annulee','b','Go','/admin','2026-12-18','cancelled');
  `)
}, 60_000)

describe("L169 — store.ts réel", () => {
  it("envois de la semaine : le 2/2 compte, les échecs et la campagne exclue non", async () => {
    const all = await newsletterStore.weekSendCounts!("2026-11-30", "2026-12-06", 0)
    expect(Object.fromEntries(all)).toEqual({ "a@x.fr": 2, "b@x.fr": 1 })
    const without = await newsletterStore.weekSendCounts!("2026-11-30", "2026-12-06", 1)
    expect(Object.fromEntries(without)).toEqual({ "b@x.fr": 1 })
  })

  it("ticket du jour : reconnu même terminé, jamais un autre jour", async () => {
    expect(await newsletterStore.hasTicketOn!("2026-12-01")).toBe(true)
    expect(await newsletterStore.hasTicketOn!("2026-12-02")).toBe(false)
  })

  it("journal : un rebond est compté à part, pas dans les envoyés", async () => {
    await pg.exec(`INSERT INTO "newsletter_deliveries" ("campaignId","email","dayKey","status") VALUES (1,'r@x.fr','2026-11-30','bounced')`)
    const row = (await listNewsletterJournal()).find((j) => j.id === 1)!
    expect(row).toMatchObject({ sent: 1, bounced: 1 })
  })

  it("campagne à date : la plus ancienne arrivée à échéance, jamais une future", async () => {
    expect(await newsletterStore.findDueScheduled!("2026-12-03")).toBeNull()
    expect((await newsletterStore.findDueScheduled!("2026-12-12"))?.subject).toBe("tot")
  })

  it("conflits : date prise, même semaine, semaine libre ; une annulée ne bloque pas", async () => {
    expect(await findCampaignConflict("2026-12-01")).toBe("date")
    expect(await findCampaignConflict("2026-12-10")).toBe("date")
    expect(await findCampaignConflict("2026-12-12")).toBe("semaine")
    expect(await findCampaignConflict("2026-12-18")).toBeNull()
  })
})

describe("L169 — panneau super-admin", () => {
  const data: NewsletterPanelData = {
    migrationApplied: true,
    configReady: true,
    missing: [],
    problems: [],
    paused: false,
    pausedReason: null,
    nextSend: "mardi, 10 h",
    freshCount: 0,
    dailyCap: 20,
    stats: null,
    journal: [{ id: 1, sendDate: "2026-12-01", newsIds: ["N1"], adviceId: "C01", status: "done", sent: 1, failed: 0, bounced: 2, opened: 0, unsubscribed: 0, pending: null }],
    advice: {
      stock: 1,
      next: { id: "C01", titre: "Titre du conseil" },
      nextSend: "mardi, 10 h",
      preview: ["<p>apercu-ticket</p>"],
      toReview: [{ id: "C02", titre: "À relire", texte: "Texte à relire" }],
    },
    scheduled: [{ id: 4, subject: "Annonce", body: "Corps de la campagne", ctaLabel: "Bouton choisi", ctaHref: "/admin", sendOn: "2026-12-10", status: "scheduled" }],
  }
  const html = renderToStaticMarkup(createElement(NewsletterPanel, { data }))

  it("aperçu du prochain ticket et entrées à relire", () => {
    expect(html).toContain("apercu-ticket")
    expect(html).toContain("Texte à relire")
  })
  it("campagne planifiée : texte et bouton consultables avant l'envoi", () => {
    expect(html).toContain("Aperçu de la campagne « Annonce »")
    expect(html).toContain("Corps de la campagne")
    expect(html).toContain("BOUTON CHOISI")
  })
  it("journal : les rebonds sont affichés", () => {
    expect(html).toContain("2 rebonds")
    expect(html).toContain("Rebonds")
  })
  it("journal : le conseil parti reste indiqué à côté des nouveautés", () => {
    expect(html).toContain("N1 · Conseil C01")
  })
})
