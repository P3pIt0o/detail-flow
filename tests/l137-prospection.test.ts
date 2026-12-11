import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — prospection par e-mail : sur PostgreSQL en mémoire ; sites et e-mails simulés. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown, flow: true } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => holder.flow }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))

import { outreachDomain } from "@/lib/brand"
import { weatherMessage } from "@/lib/flow/automation/messages"
import { emailHash, extractEmails, isBusinessAddress } from "@/lib/flow/agent/outreach-rules"
import { isPublicAddress, readSitePage, findBusinessEmail, type SiteDeps } from "@/lib/flow/agent/site-reader"
import { outreachUnsubscribeUrl } from "@/lib/flow/agent/outreach-unsubscribe"
import {
  approveOutreach,
  prepareOutreach,
  recordPlatformOptOut,
  runCompanyOutreach,
  markReplied,
  listOutreach,
  OUTREACH_MONTHLY_CAP,
  type OutreachDeps,
} from "@/lib/flow/agent/outreach"
import { saveMode, saveKnob, setPaused } from "@/lib/flow/agent/settings-store"
import { GET, POST } from "@/app/api/flow/outreach/unsubscribe/route"

const ENV = { FLOW_OUTREACH_DOMAIN: "pro.example-envois.fr", EMAIL_FROM: "Resa <contact@example-resa.fr>", BETTER_AUTH_SECRET: "s3cret", NEXT_PUBLIC_SITE_URL: "https://app.example.fr" }
const A = 1
const B = 2

describe("L137 — domaine d'envoi dédié", () => {
  it("absent, invalide ou égal à celui des réservations : aucune prospection", () => {
    expect(outreachDomain({})).toBeNull()
    expect(outreachDomain({ FLOW_OUTREACH_DOMAIN: "http://x.fr" })).toBeNull()
    expect(outreachDomain({ FLOW_OUTREACH_DOMAIN: "example-resa.fr", EMAIL_FROM: ENV.EMAIL_FROM })).toBeNull()
    expect(outreachDomain(ENV)).toBe("pro.example-envois.fr")
  })
})

describe("L137 — adresses d'entreprise seulement", () => {
  it("refuse les adresses nominatives et les autres domaines", () => {
    const site = "https://www.garage-martin.fr/"
    expect(isBusinessAddress("contact@garage-martin.fr", site)).toBe(true)
    expect(isBusinessAddress("accueil@garage-martin.fr", site)).toBe(true)
    for (const bad of ["jean.martin@garage-martin.fr", "jmartin@garage-martin.fr", "contact@gmail.com", "contact@autre.fr", "contact.jean@garage-martin.fr", "contact@garage-martin.fr.evil.com"]) {
      expect(isBusinessAddress(bad, site)).toBe(false)
    }
  })
  it("lit les adresses d'une page", () => {
    expect(extractEmails('<a href="mailto:Contact@Garage.fr?subject=x">écrire</a> accueil&#64;garage.fr')).toEqual(["contact@garage.fr", "accueil@garage.fr"])
  })
})

describe("L137 — lecture d'un site sans accès au réseau interne", () => {
  const ok = (body: string) => ({ status: 200, location: null, body })
  const deps = (over: Partial<SiteDeps> = {}): SiteDeps => ({
    resolve: async () => ["93.184.216.34"],
    request: async () => ok(""),
    ...over,
  })

  it("reconnaît les adresses publiques", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.20.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "2002:7f00:1::1", "n'importe"]) {
      expect(isPublicAddress(ip), ip).toBe(false)
    }
    expect(isPublicAddress("93.184.216.34")).toBe(true)
    expect(isPublicAddress("2606:2800:220:1::1")).toBe(true)
  })

  it("refuse http, port, identifiants, adresse IP et résolution privée (même partielle), sans aucune requête", async () => {
    const request = vi.fn(async () => ok("x"))
    for (const url of ["http://site.fr/", "https://site.fr:8443/", "https://u:p@site.fr/", "https://127.0.0.1/", "https://[::1]/", "https://localhost/"]) {
      expect(await readSitePage(url, deps({ request }))).toBeNull()
    }
    expect(await readSitePage("https://site.fr/", deps({ request, resolve: async () => ["93.184.216.34", "10.0.0.1"] }))).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it("fixe la connexion sur l'adresse vérifiée (résolution unique par page)", async () => {
    let n = 0
    const request = vi.fn(async () => ok("x"))
    await readSitePage("https://site.fr/", deps({ request, resolve: async () => (n++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"]) }))
    expect(request).toHaveBeenCalledWith(expect.any(URL), "93.184.216.34")
    expect(n).toBe(1)
  })

  it("revérifie chaque redirection (http, autre domaine, adresse privée)", async () => {
    for (const location of ["http://site.fr/c", "https://autre.fr/", "https://169.254.169.254/latest"]) {
      const request = vi.fn(async () => ({ status: 302, location, body: "" }))
      expect(await readSitePage("https://site.fr/", deps({ request }))).toBeNull()
      expect(request).toHaveBeenCalledTimes(1)
    }
  })

  it("trois pages au plus, et seulement une adresse d'entreprise du même domaine", async () => {
    const seen: string[] = []
    const email = await findBusinessEmail("https://www.site.fr/", deps({ request: async (u) => (seen.push(u.pathname), ok("jean@site.fr")) }))
    expect(email).toBeNull()
    expect(seen.length).toBeLessThanOrEqual(3)
    expect(await findBusinessEmail("https://site.fr/", deps({ request: async () => ok("contact@site.fr") }))).toBe("contact@site.fr")
  })
})

describe("L137 — envois", () => {
  let pg: PGlite
  const sent: Array<{ to: string; replyTo?: string; fromAddress?: string; html: string; companyFrom?: string }> = []
  // Mardi 10 h à Paris.
  const NOW = new Date("2026-12-08T09:00:00Z")
  const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000)
  const deps: OutreachDeps = {
    env: ENV,
    findEmail: async (website) => `contact@${new URL(website).hostname}`,
    send: async (a) => (sent.push(a as never), { ok: true, id: "m" }),
  }

  beforeAll(async () => {
    Object.assign(process.env, ENV)
    pg = new PGlite()
    await pg.exec(`
      CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text, city text, status text);
      CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
      CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, "businessName" text, "businessEmail" text, "businessAddress" text, review_request_enabled boolean DEFAULT false, "updatedAt" timestamp);
      CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text DEFAULT 'NEW', source text DEFAULT 'FLOW', "contactName" text, email text,
        "contactedAt" timestamp, "nextFollowUpAt" timestamp, "sourceMetadata" jsonb, "updatedAt" timestamp);
      CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer, "customerEmail" text);
      INSERT INTO companies (name, slug, timezone, status) VALUES ('Brillance A', 'a', 'Europe/Paris', 'ACTIVE'), ('Brillance B', 'b', 'Europe/Paris', 'ACTIVE');
      INSERT INTO settings ("companyId", "businessName", "businessEmail") VALUES (1, 'Brillance A', 'pro-a@example.fr'), (2, 'Brillance B', 'pro-b@example.fr');`)
    await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
    await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
    holder.db = drizzle(pg)
  })
  afterAll(async () => {
    await pg.close()
  })
  beforeEach(async () => {
    sent.length = 0
    holder.flow = true
    await pg.exec(`DELETE FROM flow_outreach; DELETE FROM flow_outreach_opt_outs; DELETE FROM leads; DELETE FROM bookings; DELETE FROM flow_agent_settings`)
  })

  async function addLeads(companyId: number, n: number, prefix = `c${companyId}`, category = "repair_shops") {
    for (let i = 0; i < n; i++) {
      await pg.query(`INSERT INTO leads ("companyId", "contactName", "sourceMetadata") VALUES ($1, $2, $3)`, [
        companyId,
        `Garage ${prefix}-${i}`,
        JSON.stringify({ category, website: `https://${prefix}-${i}.fr` }),
      ])
    }
  }
  const prepare = (companyId: number, d: OutreachDeps = deps) => prepareOutreach(companyId, { planId: 7, angle: "repair_shops", category: "repair_shops" }, NOW, d)

  it("rien ne part sans « Flow s'en occupe » ni geste ; « Désactivé » ne prépare rien", async () => {
    await addLeads(A, 2)
    await saveMode(A, "prospecting", "off")
    expect(await prepare(A)).toBe(0)
    await saveMode(A, "prospecting", "ask")
    expect(await prepare(A)).toBe(2)
    await runCompanyOutreach(A, NOW, deps)
    expect(sent).toHaveLength(0)
    expect(await approveOutreach(B, 7)).toBe(0)
    expect(await approveOutreach(A, 7)).toBe(2)
    await runCompanyOutreach(A, NOW, deps)
    expect(sent).toHaveLength(2)
  })

  it("envoie au nom du pro : Reply-To, domaine dédié, désinscription", async () => {
    await addLeads(A, 1)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await runCompanyOutreach(A, NOW, deps)
    expect(sent[0]).toMatchObject({ to: "contact@c1-0.fr", replyTo: "pro-a@example.fr", fromAddress: "flow@pro.example-envois.fr" })
    expect(sent[0].html).toContain("/api/flow/outreach/unsubscribe?")
    const lead = await pg.query<{ status: string }>(`SELECT status FROM leads`)
    expect(lead.rows[0].status).toBe("CONTACTED")
  })

  it("rien sans domaine dédié, sans e-mail du pro, en pause, la nuit, le week-end ou sans le droit Flow", async () => {
    await addLeads(A, 1)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await runCompanyOutreach(A, NOW, { ...deps, env: { ...ENV, FLOW_OUTREACH_DOMAIN: "" } })
    await runCompanyOutreach(A, new Date("2026-12-08T21:00:00Z"), deps)
    await runCompanyOutreach(A, new Date("2026-12-12T09:00:00Z"), deps)
    await setPaused(A, true)
    await runCompanyOutreach(A, NOW, deps)
    await setPaused(A, false)
    holder.flow = false
    await runCompanyOutreach(A, NOW, deps)
    holder.flow = true
    await pg.exec(`UPDATE settings SET "businessEmail" = '' WHERE "companyId" = 1`)
    await runCompanyOutreach(A, NOW, deps)
    await pg.exec(`UPDATE settings SET "businessEmail" = 'pro-a@example.fr' WHERE "companyId" = 1`)
    expect(sent).toHaveLength(0)
    await runCompanyOutreach(A, NOW, deps)
    expect(sent).toHaveLength(1)
  })

  it("10 par jour au plus, y compris avec deux passes en même temps ; réglable plus bas", async () => {
    await addLeads(A, 25)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await prepare(A)
    await prepare(A)
    await Promise.all([runCompanyOutreach(A, NOW, deps), runCompanyOutreach(A, NOW, deps)])
    await runCompanyOutreach(A, NOW, deps)
    expect(sent).toHaveLength(10)
    await saveKnob(A, "perDay", 3)
    await runCompanyOutreach(A, day(1), deps)
    expect(sent).toHaveLength(13)
  })

  it("plafond mensuel par entreprise, relances comprises", async () => {
    expect(OUTREACH_MONTHLY_CAP).toBe(300)
    await addLeads(A, 2)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await pg.exec(`INSERT INTO flow_outreach ("companyId", "leadId", angle, email, email_hash, step, status, sent_day)
      SELECT 1, 1000 + g, 'x', 'contact@x' || g || '.fr', 'h' || g, 1, 'sent', '2026-12-01' FROM generate_series(1, 299) g`)
    await runCompanyOutreach(A, NOW, deps)
    expect(sent).toHaveLength(1)
  })

  it("une seule relance, à J+5", async () => {
    await addLeads(A, 1)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await runCompanyOutreach(A, NOW, deps)
    await runCompanyOutreach(A, day(3), deps)
    expect(sent).toHaveLength(1)
    await runCompanyOutreach(A, day(6), deps)
    await runCompanyOutreach(A, day(14), deps)
    // Même en « Flow s'en occupe » : la relance attend le « Pas de réponse reçue ? » du pro.
    expect(sent).toHaveLength(1)
    expect(await approveOutreach(B, 7)).toBe(0)
    expect(await approveOutreach(A, 7)).toBe(1)
    await runCompanyOutreach(A, day(14), deps)
    await runCompanyOutreach(A, day(15), deps)
    expect(sent).toHaveLength(2)
  })

  it("une relance vieille de plus de 14 jours n'est plus approuvée par le geste du pro", async () => {
    await addLeads(A, 1)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await runCompanyOutreach(A, NOW, deps)
    await runCompanyOutreach(A, day(6), deps)
    await pg.exec(`UPDATE flow_outreach SET created_at = now() - interval '20 days' WHERE step = 2`)
    expect(await approveOutreach(A, 99)).toBe(0)
  })

  it("SMS météo court : le lien seul, sans liste de créneaux", () => {
    const m = weatherMessage({
      name: "Léa Martin", companyName: "Clean Auto", kind: "rain", whenLabel: "mardi 9 décembre à 10:00",
      manageUrl: null, bookingUrl: "https://x.fr/r",
      reschedule: { url: `https://x.fr/reservation/deplacer/${"t".repeat(43)}`, slotLabels: ["a", "b", "c"] },
    })
    expect(m.text.length).toBeLessThan(260)
    expect(m.text).not.toContain("Créneaux libres")
  })

  it("la relance s'arrête sur réponse signalée, statut changé ou désinscription", async () => {
    await addLeads(A, 3)
    await saveMode(A, "prospecting", "auto")
    await prepare(A)
    await runCompanyOutreach(A, NOW, deps)
    const rows = await listOutreach(A)
    expect(await markReplied(B, rows[0].id, NOW)).toBe(false)
    expect(await markReplied(A, rows.find((r) => r.email === "contact@c1-0.fr")!.id, NOW)).toBe(true)
    await pg.exec(`UPDATE leads SET status = 'LOST' WHERE "contactName" = 'Garage c1-1'`)
    await recordPlatformOptOut(emailHash("contact@c1-2.fr"))
    await runCompanyOutreach(A, day(6), deps)
    expect(sent).toHaveLength(3)
  })

  it("désinscrit chez A : plus jamais contacté par B ; même adresse : une seule entreprise sur 30 jours", async () => {
    await addLeads(A, 1, "same")
    await addLeads(B, 1, "same")
    await saveMode(A, "prospecting", "auto")
    await saveMode(B, "prospecting", "auto")
    await prepare(A)
    await prepare(B)
    await runCompanyOutreach(A, NOW, deps)
    await runCompanyOutreach(B, NOW, deps)
    expect(sent).toHaveLength(1)
    await recordPlatformOptOut(emailHash("contact@same-0.fr"))
    await runCompanyOutreach(B, day(40), deps)
    await runCompanyOutreach(A, day(40), deps)
    expect(sent).toHaveLength(1)
  })

  it("jamais un prospect déjà contacté, un client, ni une adresse absente ou nominative", async () => {
    await addLeads(A, 4)
    await saveMode(A, "prospecting", "auto")
    await pg.exec(`UPDATE leads SET status = 'CONTACTED', "contactedAt" = now() WHERE "contactName" = 'Garage c1-0';
      INSERT INTO bookings ("companyId", "customerEmail") VALUES (1, 'Contact@c1-1.fr')`)
    const d = { ...deps, findEmail: async (w: string) => (w.includes("c1-2") ? "jean.dupont@c1-2.fr" : w.includes("c1-3") ? null : `contact@${new URL(w).hostname}`) }
    await prepare(A, d)
    await runCompanyOutreach(A, NOW, d)
    expect(sent).toHaveLength(0)
  })

  it("le tenant B ne voit et ne déclenche rien du tenant A", async () => {
    await addLeads(A, 1)
    await saveMode(A, "prospecting", "auto")
    await saveMode(B, "prospecting", "auto")
    await prepare(A)
    expect(await listOutreach(B)).toEqual([])
    expect(await prepare(B)).toBe(0)
    await runCompanyOutreach(B, NOW, deps)
    expect(sent).toHaveLength(0)
  })

  it("lien de désinscription : le GET n'écrit rien, le POST écrit une empreinte ; jeton faux refusé", async () => {
    const hash = emailHash("contact@c1-0.fr")
    const url = outreachUnsubscribeUrl(hash, ENV)!
    const count = async () => (await pg.query(`SELECT 1 FROM flow_outreach_opt_outs`)).rows.length
    expect((await GET(new Request(url))).status).toBe(200)
    expect(await count()).toBe(0)
    expect((await POST(new Request(url.replace(/t=[^&]+/, "t=faux"), { method: "POST" }))).status).toBe(400)
    expect(await count()).toBe(0)
    expect((await POST(new Request(url, { method: "POST" }))).status).toBe(200)
    expect(await count()).toBe(1)
    expect(JSON.stringify((await pg.query(`SELECT * FROM flow_outreach_opt_outs`)).rows)).not.toContain("@")
  })
})
