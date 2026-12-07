import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L110 — conseil du jour sur une VRAIE base PostgreSQL en mémoire avec la vraie
 * migration : cloisonnement A/B, gestes de la carte, envoi du matin
 * (notification, repli e-mail, idempotence, heure, fuseau), désinscription.
 * E-mails et notifications simulés.
 */
const { holder, emailMock, pushMock } = vi.hoisted(() => ({
  holder: {
    db: null as unknown,
    companyId: 1,
    userId: "u-a",
    role: "OWNER",
    isSuperAdmin: false,
    customSiteKey: null as string | null,
    timezone: "Europe/Paris",
    canProducts: true,
  },
  emailMock: vi.fn(),
  pushMock: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => holder.canProducts }))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/email/send", () => ({ sendEmail: emailMock }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({
    tenant: { id: holder.companyId, customSiteKey: holder.customSiteKey, timezone: holder.timezone },
    user: { id: holder.userId },
    role: holder.role,
    isSuperAdmin: holder.isSuperAdmin,
  }),
}))

import * as schema from "@/lib/db/schema"
import { getCoachCard, runCoachPass, type CoachSendDeps } from "@/lib/coach/send"
import { getPreferences, listHistory, listSendRecipients, savePreferences } from "@/lib/coach/store"
import { COACH_HOURS } from "@/lib/coach/types"
import { loadSignals } from "@/lib/coach/signals"
import { buildCoachUnsubscribeUrl, makeCoachOptOutToken } from "@/lib/coach/unsubscribe"
import { makeFlowOptOutToken } from "@/lib/flow/automation/unsubscribe"
import { unsubscribeHeaders } from "@/lib/coach/messages"
import { coachAnswerAction, coachFeedbackAction, saveCoachSettingsAction } from "@/app/admin/(dashboard)/coach-actions"
import { GET as unsubGET, POST as unsubPOST } from "@/app/api/coach/unsubscribe/route"

const A = 1
const B = 2
const SPIRIT = 3
const MIGRATION = readFileSync("scripts/l110-coach-migration.sql", "utf8")
const SECRET = "test-secret-l110"
/** 08:30 à Paris (hiver). */
const NOW = new Date("2026-12-03T07:30:00Z")
const TODAY = "2026-12-03"
const VAPID = { publicKey: "pub", privateKey: "priv", subject: "mailto:test@detailflow.test" }

let pg: PGlite

const BASE_TABLES = `
  CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL DEFAULT '', email text NOT NULL UNIQUE);
  CREATE TABLE companies (id serial PRIMARY KEY, name text NOT NULL, slug text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'ACTIVE',
    timezone text NOT NULL DEFAULT 'Europe/Paris', "customSiteKey" text, "onboardingIntent" text);
  CREATE TABLE company_members (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id), "userId" text NOT NULL REFERENCES "user"(id),
    role text NOT NULL DEFAULT 'EMPLOYEE', "createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE ("companyId", "userId"));
  CREATE TABLE push_subscriptions (id serial PRIMARY KEY, "companyId" int NOT NULL, "userId" text NOT NULL, endpoint text NOT NULL,
    p256dh text NOT NULL, auth text NOT NULL, "disabledTypes" jsonb NOT NULL DEFAULT '[]', "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE invoices (id serial PRIMARY KEY, "companyId" int NOT NULL, "documentType" text NOT NULL DEFAULT 'invoice', status text NOT NULL,
    "balanceCents" int NOT NULL DEFAULT 0, "totalCents" int NOT NULL DEFAULT 0, "originalInvoiceId" int, "dueDate" date);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int NOT NULL, date date NOT NULL, status text NOT NULL);
  CREATE TABLE reviews (id serial PRIMARY KEY, "companyId" int NOT NULL, visible boolean NOT NULL DEFAULT true);
  CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int NOT NULL UNIQUE, reviews_source text, google_place_id text,
    mobile_service_enabled boolean, workshop_enabled boolean, workshop_address text, workshop_postal_code text, workshop_city text,
    "businessEmail" text);
`

const rows = async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows
const history = (companyId: number, userId: string) =>
  rows<{ id: number; tip_id: string; theme: string; reason: string; feedback: string | null; sent_at: Date | null; sent_channel: string | null }>(
    `SELECT id, tip_id, theme, reason, feedback, sent_at, sent_channel FROM coach_history WHERE "companyId" = $1 AND "userId" = $2 ORDER BY id`,
    [companyId, userId],
  )
const prefsCount = async () => Number((await rows<{ n: number }>(`SELECT count(*)::int AS n FROM coach_preferences`))[0].n)

const as = (companyId: number, userId: string, over: Partial<typeof holder> = {}) => {
  Object.assign(holder, { companyId, userId, role: "OWNER", isSuperAdmin: false, customSiteKey: null, timezone: "Europe/Paris", ...over })
}
const card = (companyId: number, userId: string, over: { role?: string; customSiteKey?: string | null; timezone?: string } = {}) =>
  getCoachCard({
    companyId,
    userId,
    role: over.role ?? "OWNER",
    timezone: over.timezone ?? "Europe/Paris",
    customSiteKey: over.customSiteKey ?? null,
    href: (p) => p,
    now: NOW,
  })
const deps = (vapid: typeof VAPID | null = VAPID): CoachSendDeps => ({ vapid: () => vapid, sendPush: pushMock, sendEmail: emailMock })
const choose = (companyId: number, userId: string, over: Partial<Parameters<typeof savePreferences>[2]> = {}) =>
  savePreferences(companyId, userId, { enabled: true, level: "debutant", channel: "email", hour: 8, disabledThemes: [], ...over })

beforeAll(async () => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  process.env.BETTER_AUTH_SECRET = SECRET
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detailflow.test"
  pg = new PGlite()
  await pg.exec(BASE_TABLES)
  await pg.exec(MIGRATION)
  await pg.exec(MIGRATION) // rejouable
  holder.db = drizzle(pg, { schema })
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
  delete process.env.NOTIFICATIONS_ENABLED
})

beforeEach(async () => {
  as(A, "u-a")
  holder.canProducts = true
  emailMock.mockReset()
  emailMock.mockResolvedValue({ ok: true, id: "mail-1" })
  pushMock.mockReset()
  pushMock.mockResolvedValue({ status: 201 })
  await pg.exec(`
    TRUNCATE coach_history, coach_preferences, push_subscriptions, invoices, bookings, reviews, settings, company_members, companies, "user" RESTART IDENTITY CASCADE;
    INSERT INTO "user" (id, email) VALUES ('u-a', 'a@exemple.fr'), ('u-a-emp', 'emp@exemple.fr'), ('u-b', 'b@exemple.fr'),
      ('u-s', 's@exemple.fr'), ('u-old', 'old@exemple.fr'), ('u-admin', 'admin@detailflow.test'), ('u-m', 'm@exemple.fr');
    INSERT INTO companies (id, name, slug, "customSiteKey", timezone) VALUES
      (1, 'Atelier A', 'atelier-a', NULL, 'Europe/Paris'), (2, 'Brillance B', 'atelier-b', NULL, 'Europe/Paris'),
      (3, 'Spirit', 'spirit-acs', 'spirit-acs', 'Europe/Paris'), (4, 'Martinique', 'mq', NULL, 'America/Martinique');
    INSERT INTO company_members ("companyId", "userId", role) VALUES
      (1, 'u-a', 'OWNER'), (1, 'u-a-emp', 'EMPLOYEE'), (2, 'u-b', 'OWNER'), (3, 'u-s', 'OWNER'), (4, 'u-m', 'OWNER');
    -- A : une facture impayée, agenda vide, aucun avis. B : rien d'impayé, agenda rempli, 6 avis.
    INSERT INTO invoices ("companyId", status, "balanceCents", "totalCents", "dueDate") VALUES (1, 'issued', 5000, 5000, '2000-01-01'), (2, 'paid', 0, 9000, '2000-01-01');
    INSERT INTO bookings ("companyId", date, status) VALUES (2, '2026-12-04', 'confirmed'), (1, '2026-12-20', 'confirmed');
    INSERT INTO reviews ("companyId") SELECT 2 FROM generate_series(1, 6);
    INSERT INTO settings ("companyId", reviews_source, mobile_service_enabled, workshop_enabled) VALUES (1, 'manual', true, false), (2, 'manual', true, true);
  `)
})

describe("L110 — migration", () => {
  it("additive et idempotente (rejouée deux fois sans erreur)", async () => {
    await pg.exec(MIGRATION)
    const code = MIGRATION.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
    expect(code).not.toMatch(/\b(DROP|RENAME|ALTER\s+COLUMN|TRUNCATE|DELETE\s+FROM|UPDATE)\b/i)
    expect(MIGRATION.match(/CREATE TABLE IF NOT EXISTS/g)).toHaveLength(2)
    expect(MIGRATION).not.toMatch(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/)
  })
})

describe("L110 — signaux lus dans les seules données de l'entreprise", () => {
  it("A : impayés et agenda vide ; B : rien", async () => {
    expect(await loadSignals(A, TODAY)).toEqual({ impayes: true, agenda_vide: true, peu_avis: true })
    expect(await loadSignals(B, TODAY)).toEqual({ impayes: false, agenda_vide: false, peu_avis: false })
  })

  it("facture non échue ou sans échéance : pas d'impayé (« en retard » seulement)", async () => {
    await pg.exec(`UPDATE invoices SET "dueDate" = '2999-01-01' WHERE "companyId" = 1`)
    expect((await loadSignals(A, TODAY)).impayes).toBe(false)
    await pg.exec(`UPDATE invoices SET "dueDate" = NULL WHERE "companyId" = 1`)
    expect((await loadSignals(A, TODAY)).impayes).toBe(false)
  })

  it("heures d'envoi de 6 h à 20 h", () => {
    expect([...COACH_HOURS]).toEqual(Array.from({ length: 15 }, (_, i) => i + 6))
  })

  it("la base accepte toutes les heures proposées (6 h à 20 h) et refuse les autres", async () => {
    for (const h of COACH_HOURS) await savePreferences(A, "u-a", { enabled: true, level: "debutant", channel: "email", hour: h, disabledThemes: [] })
    expect((await getPreferences(A, "u-a"))?.hour).toBe(20)
    await expect(pg.exec(`UPDATE coach_preferences SET send_hour = 5`)).rejects.toThrow()
    await expect(pg.exec(`UPDATE coach_preferences SET send_hour = 21`)).rejects.toThrow()
  })

  it("e-mail professionnel : propriétaire/admin seulement, l'employé garde son adresse", async () => {
    await pg.exec(`UPDATE settings SET "businessEmail" = 'pro@a.fr' WHERE "companyId" = 1`)
    await pg.exec(`INSERT INTO "user" (id, email) VALUES ('u-a-emp', 'emp@a.fr') ON CONFLICT (id) DO UPDATE SET email = 'emp@a.fr'`)
    await savePreferences(A, "u-a", { enabled: true, level: "debutant", channel: "email", hour: 8, disabledThemes: [] })
    await savePreferences(A, "u-a-emp", { enabled: true, level: "debutant", channel: "email", hour: 8, disabledThemes: [] })
    const mails = Object.fromEntries((await listSendRecipients()).map((r) => [r.userId, r.email]))
    expect(mails["u-a"]).toBe("pro@a.fr")
    expect(mails["u-a-emp"]).toBe("emp@a.fr")
  })

  it("avoir qui solde la facture : plus d'impayé ; source Google : signal d'avis coupé", async () => {
    await pg.exec(`INSERT INTO invoices ("companyId", "documentType", status, "totalCents", "originalInvoiceId") VALUES (1, 'credit_note', 'issued', 5000, 1);
      UPDATE settings SET reviews_source = 'google' WHERE "companyId" = 1;`)
    expect(await loadSignals(A, TODAY)).toMatchObject({ impayes: false, peu_avis: false })
  })
})

describe("L110 — carte du jour et cloisonnement", () => {
  it("A voit un conseil d'argent (impayé) ; B, sans impayé, n'en reçoit pas", async () => {
    const a = await card(A, "u-a")
    expect(a?.tip.themeLabel).toBe("Facturation et argent")
    expect((await history(A, "u-a"))[0]).toMatchObject({ theme: "argent", reason: "impayes" })
    const b = await card(B, "u-b")
    expect(b).not.toBeNull()
    expect((await history(B, "u-b"))[0].reason).not.toMatch(/impayes|agenda_vide|peu_avis/)
    // Le même utilisateur n'a aucune trace dans une autre entreprise.
    expect(await listHistory(B, "u-a", "2000-01-01")).toEqual([])
  })

  it("« Pas pour moi » reste connu au-delà de la fenêtre d'historique", async () => {
    await pg.exec(`INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason, feedback) VALUES
      (1, 'u-a', '2020-01-01', 'refuse', 'argent', 'rotation', 'pas_pour_moi'),
      (1, 'u-a', '2020-01-02', 'vu', 'argent', 'rotation', NULL),
      (2, 'u-a', '2020-01-03', 'autre-entreprise', 'argent', 'rotation', 'pas_pour_moi')`)
    expect((await listHistory(A, "u-a", "2025-01-01")).map((h) => h.tipId)).toEqual(["refuse"])
  })

  it("même conseil toute la journée (un seul enregistrement par jour)", async () => {
    const first = await card(A, "u-a")
    const second = await card(A, "u-a")
    expect(second?.tip.id).toBe(first?.tip.id)
    expect(await history(A, "u-a")).toHaveLength(1)
  })

  it("première fois : seul le niveau est demandé, enregistré pour soi seulement ; aucun envoi activé", async () => {
    const first = await card(A, "u-a")
    expect(first).toMatchObject({ askLevel: true, canWrite: true })
    expect(first).not.toHaveProperty("askChannel")
    expect(await coachAnswerAction({ level: "confirme" })).toEqual({ ok: true })
    expect(await getPreferences(A, "u-a")).toMatchObject({ level: "confirme", channel: null })
    expect(await getPreferences(B, "u-a")).toMatchObject({ level: null, channel: null })
    expect(await card(A, "u-a")).toMatchObject({ askLevel: false })
    expect(await coachAnswerAction({ level: "expert" })).toMatchObject({ ok: false })
  })

  it("« Utile » : une seule réponse, sur son propre conseil du jour", async () => {
    const a = await card(A, "u-a")
    as(B, "u-b")
    expect(await coachFeedbackAction({ historyId: a!.historyId, feedback: "utile" })).toMatchObject({ ok: false })
    as(A, "u-a-emp", { role: "EMPLOYEE" })
    expect(await coachFeedbackAction({ historyId: a!.historyId, feedback: "utile" })).toMatchObject({ ok: false })
    expect((await history(A, "u-a"))[0].feedback).toBeNull()
    as(A, "u-a")
    expect(await coachFeedbackAction({ historyId: a!.historyId, feedback: "utile" })).toEqual({ ok: true })
    expect(await coachFeedbackAction({ historyId: a!.historyId, feedback: "plus_tard" })).toMatchObject({ ok: false })
    expect((await history(A, "u-a"))[0].feedback).toBe("utile")
    expect(await card(A, "u-a")).toMatchObject({ answered: true })
    expect(await coachFeedbackAction({ historyId: a!.historyId, feedback: "pirate" })).toMatchObject({ ok: false })
  })

  it("un conseil d'un autre jour ne peut plus recevoir de réponse", async () => {
    await pg.exec(`INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason) VALUES (1, 'u-a', '2026-12-01', 'technique-deux-seaux', 'technique', 'rotation')`)
    const old = (await history(A, "u-a"))[0]
    expect(await coachFeedbackAction({ historyId: old.id, feedback: "utile" })).toMatchObject({ ok: false })
  })

  it("réglages : B ne modifie pas ceux de A ; arrêt complet = plus de carte", async () => {
    as(B, "u-b")
    const off = { enabled: false, level: "debutant", channel: "none", hour: 8, disabledThemes: [] }
    expect(await saveCoachSettingsAction(off)).toEqual({ ok: true })
    expect(await getPreferences(A, "u-a")).toMatchObject({ enabled: true })
    expect(await card(B, "u-b")).toBeNull()
    expect(await card(A, "u-a")).not.toBeNull()
    expect(await saveCoachSettingsAction({ ...off, hour: 4 })).toMatchObject({ ok: false })
  })

  it("thème coupé : effet immédiat sur le choix", async () => {
    await choose(A, "u-a", { disabledThemes: ["argent"] })
    const a = await card(A, "u-a")
    expect(a?.tip.themeLabel).not.toBe("Facturation et argent")
  })

  it("carte déjà affichée puis thème coupé : le conseil n'est plus montré ni envoyé", async () => {
    expect((await card(A, "u-a"))?.tip.themeLabel).toBe("Facturation et argent")
    await choose(A, "u-a", { disabledThemes: ["argent"] })
    expect(await card(A, "u-a")).toBeNull()
    await runCoachPass(NOW, deps())
    expect(emailMock).not.toHaveBeenCalled()
  })

  it("employé : ni argent ni clients ni publicité, même avec un impayé", async () => {
    const e = await card(A, "u-a-emp", { role: "EMPLOYEE" })
    expect(["Technique", "Produits"]).toContain(e?.tip.themeLabel)
  })

  it("formule sans « Mes produits » (FREE) : carte et e-mail mènent aux prestations", async () => {
    await pg.exec(`INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason) VALUES (1, 'u-a', '${TODAY}', 'produits-shampoing', 'produits', 'rotation')`)
    expect((await card(A, "u-a"))?.tip).toMatchObject({ href: "/admin/produits", actionLabel: "Voir mes produits" })
    holder.canProducts = false
    expect((await card(A, "u-a"))?.tip).toMatchObject({ href: "/admin/prestations", actionLabel: "Voir mes prestations" })
    await choose(A, "u-a")
    await runCoachPass(NOW, deps())
    const mail = emailMock.mock.calls[0][0]
    expect(mail.text).toContain("Voir mes prestations : https://detailflow.test/admin/prestations")
    expect(mail.html).not.toContain("/admin/produits")
  })

  it("réservation seule : un onglet de vitrine masqué renvoie aux prestations (carte et e-mail)", async () => {
    await pg.exec(`INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason) VALUES (1, 'u-a', '${TODAY}', 'publicite-page-site-a-jour', 'publicite', 'rotation')`)
    expect((await card(A, "u-a"))?.tip).toMatchObject({ href: "/admin/parametres?tab=site", actionLabel: "Voir mon site" })
    await pg.exec(`UPDATE companies SET "onboardingIntent" = 'booking_only' WHERE id = 1`)
    try {
      expect((await card(A, "u-a"))?.tip).toMatchObject({ href: "/admin/prestations", actionLabel: "Voir mes prestations" })
      await choose(A, "u-a")
      await runCoachPass(NOW, deps())
      expect(emailMock.mock.calls[0][0].text).toContain("https://detailflow.test/admin/prestations")
      expect(emailMock.mock.calls[0][0].html).not.toContain("tab=site")
    } finally {
      await pg.exec(`UPDATE companies SET "onboardingIntent" = NULL WHERE id = 1`)
    }
  })

  it("site sur mesure Cleanyzer : une page masquée renvoie aux prestations (carte et e-mail)", async () => {
    await pg.exec(`INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason) VALUES (1, 'u-a', '${TODAY}', 'publicite-message-clair', 'publicite', 'rotation')`)
    expect((await card(A, "u-a"))?.tip).toMatchObject({ href: "/admin/ma-reservation" })
    await pg.exec(`UPDATE companies SET "customSiteKey" = 'cleanyzer' WHERE id = 1`)
    try {
      expect((await card(A, "u-a", { customSiteKey: "cleanyzer" }))?.tip).toMatchObject({ href: "/admin/prestations", actionLabel: "Voir mes prestations" })
      await choose(A, "u-a")
      await runCoachPass(NOW, deps())
      expect(emailMock.mock.calls[0][0].text).toContain("https://detailflow.test/admin/prestations")
      expect(emailMock.mock.calls[0][0].html).not.toContain("ma-reservation")
    } finally {
      await pg.exec(`UPDATE companies SET "customSiteKey" = NULL WHERE id = 1`)
    }
  })

  it("Spirit : ni carte, ni geste, ni envoi", async () => {
    await choose(SPIRIT, "u-s", { channel: "email" })
    expect(await card(SPIRIT, "u-s", { customSiteKey: "spirit-acs" })).toBeNull()
    as(SPIRIT, "u-s", { customSiteKey: "spirit-acs" })
    expect(await coachAnswerAction({ level: "debutant" })).toMatchObject({ ok: false })
    await runCoachPass(NOW, deps())
    expect(emailMock).not.toHaveBeenCalled()
    expect(await history(SPIRIT, "u-s")).toHaveLength(0)
  })

  it("super-admin non membre : il voit la carte sans rien enregistrer", async () => {
    const v = await card(A, "u-admin")
    expect(v).toMatchObject({ canWrite: false, askLevel: false, historyId: null })
    expect(await history(A, "u-admin")).toHaveLength(0)
    as(A, "u-admin", { isSuperAdmin: true })
    expect(await coachAnswerAction({ level: "confirme" })).toMatchObject({ ok: false })
    expect(await saveCoachSettingsAction({ enabled: false, level: "debutant", channel: "none", hour: 8, disabledThemes: [] })).toMatchObject({ ok: false })
    expect(await prefsCount()).toBe(0)
  })
})

describe("L110 — envoi du matin", () => {
  it("aucun envoi sans choix (canal jamais répondu ou « aucun »)", async () => {
    await card(A, "u-a")
    await choose(B, "u-b", { channel: "none" })
    expect(await runCoachPass(NOW, deps())).toMatchObject({ ran: true, sent: 0 })
    expect(emailMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it("e-mail : une seule fois par jour (cron rejoué), avec désinscription en un clic", async () => {
    await choose(A, "u-a")
    expect(await runCoachPass(NOW, deps())).toMatchObject({ sent: 1 })
    await runCoachPass(NOW, deps())
    await runCoachPass(new Date(NOW.getTime() + 3600000), deps())
    expect(emailMock).toHaveBeenCalledTimes(1)
    const mail = emailMock.mock.calls[0][0]
    expect(mail.to).toBe("a@exemple.fr")
    expect(mail.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/detailflow\.test\/api\/coach\/unsubscribe\?c=1&u=u-a&t=/)
    expect(mail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
    expect(mail.html).toContain("L'équipe DetailFlow")
    expect(mail.html).not.toMatch(/\bIA\b|claude|intelligence artificielle/i)
    expect((await history(A, "u-a"))[0]).toMatchObject({ sent_channel: "email" })
    expect((await history(A, "u-a"))[0].sent_at).not.toBeNull()
  })

  it("heure choisie : envoi dans les 3 heures qui suivent, jamais avant ni après", async () => {
    await choose(A, "u-a", { hour: 9 })
    await runCoachPass(NOW, deps()) // 08:30
    expect(emailMock).not.toHaveBeenCalled()
    await choose(A, "u-a", { hour: 7 })
    await runCoachPass(new Date("2026-12-03T09:00:00Z"), deps()) // 10:00, fenêtre 7 h - 10 h fermée
    expect(emailMock).not.toHaveBeenCalled()
    await runCoachPass(new Date("2026-12-03T08:59:00Z"), deps()) // 09:59
    expect(emailMock).toHaveBeenCalledTimes(1)
  })

  it("fuseau de l'entreprise : 07:30 UTC = 03:30 en Martinique, pas d'envoi", async () => {
    await choose(4, "u-m")
    await runCoachPass(NOW, deps())
    expect(emailMock).not.toHaveBeenCalled()
    await runCoachPass(new Date("2026-12-03T12:30:00Z"), deps()) // 08:30 en Martinique
    expect(emailMock).toHaveBeenCalledTimes(1)
  })

  it("arrêt complet : effet immédiat ; ancien membre exclu", async () => {
    await choose(A, "u-a", { enabled: false })
    await choose(A, "u-old")
    await runCoachPass(NOW, deps())
    expect(emailMock).not.toHaveBeenCalled()
    expect(await history(A, "u-old")).toHaveLength(0)
  })

  it("notification : seulement sur les appareils de la personne, pas d'e-mail", async () => {
    await choose(A, "u-a", { channel: "push_or_email" })
    await pg.exec(`INSERT INTO push_subscriptions ("companyId", "userId", endpoint, p256dh, auth) VALUES
      (1, 'u-a', 'https://fcm.googleapis.com/a', 'k', 'x'), (1, 'u-a-emp', 'https://fcm.googleapis.com/emp', 'k', 'x'),
      (2, 'u-a', 'https://fcm.googleapis.com/a-chez-b', 'k', 'x')`)
    await runCoachPass(NOW, deps())
    expect(pushMock).toHaveBeenCalledTimes(1)
    expect(pushMock.mock.calls[0][0].endpoint).toBe("https://fcm.googleapis.com/a")
    expect(pushMock.mock.calls[0][1]).toMatchObject({ url: "/admin", tag: `coach-${TODAY}` })
    expect(emailMock).not.toHaveBeenCalled()
    expect((await history(A, "u-a"))[0].sent_channel).toBe("push")
  })

  it("repli e-mail : aucun appareil, notification refusée ou clés absentes ; appareil disparu supprimé", async () => {
    await choose(A, "u-a", { channel: "push_or_email" })
    await choose(B, "u-b", { channel: "push_or_email" })
    await pg.exec(`INSERT INTO push_subscriptions ("companyId", "userId", endpoint, p256dh, auth) VALUES (1, 'u-a', 'https://fcm.googleapis.com/a', 'k', 'x')`)
    pushMock.mockResolvedValue({ status: 410 })
    await runCoachPass(NOW, deps())
    expect(emailMock.mock.calls.map((c) => c[0].to).sort()).toEqual(["a@exemple.fr", "b@exemple.fr"])
    expect(await rows(`SELECT id FROM push_subscriptions WHERE "companyId" = 1`)).toHaveLength(0)
    expect((await history(A, "u-a"))[0].sent_channel).toBe("email")
  })

  it("sans clés de notification : e-mail directement", async () => {
    await choose(A, "u-a", { channel: "push_or_email" })
    await pg.exec(`INSERT INTO push_subscriptions ("companyId", "userId", endpoint, p256dh, auth) VALUES (1, 'u-a', 'https://fcm.googleapis.com/a', 'k', 'x')`)
    await runCoachPass(NOW, deps(null))
    expect(pushMock).not.toHaveBeenCalled()
    expect(emailMock).toHaveBeenCalledTimes(1)
  })

  it("déjà répondu sur la carte : pas d'envoi ; envoi raté : jamais rejoué", async () => {
    await choose(A, "u-a")
    const a = await card(A, "u-a")
    await coachFeedbackAction({ historyId: a!.historyId, feedback: "utile" })
    await choose(B, "u-b")
    emailMock.mockResolvedValue({ ok: false, error: "panne" })
    await runCoachPass(NOW, deps())
    await runCoachPass(NOW, deps())
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(emailMock.mock.calls[0][0].to).toBe("b@exemple.fr")
    expect((await history(B, "u-b"))[0].sent_channel).toBe("failed")
  })

  it("plafond par passage : les personnes au-delà sont servies au passage suivant", async () => {
    await choose(A, "u-a")
    await choose(B, "u-b")
    expect(await runCoachPass(NOW, deps(), { maxSends: 1 })).toMatchObject({ sent: 1, capped: true })
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(await runCoachPass(NOW, deps(), { maxSends: 1 })).toMatchObject({ sent: 1 })
    expect(emailMock.mock.calls.map((c) => c[0].to).sort()).toEqual(["a@exemple.fr", "b@exemple.fr"])
    expect(await runCoachPass(NOW, deps(), { maxSends: 1 })).toMatchObject({ sent: 0 })
    expect(emailMock).toHaveBeenCalledTimes(2)
  })

  it("NOTIFICATIONS_ENABLED absent : rien", async () => {
    await choose(A, "u-a")
    process.env.NOTIFICATIONS_ENABLED = "false"
    expect(await runCoachPass(NOW, deps())).toEqual({ ran: false, reason: "disabled" })
    process.env.NOTIFICATIONS_ENABLED = "true"
    expect(emailMock).not.toHaveBeenCalled()
  })
})

describe("L110 — désinscription en un clic", () => {
  const url = (c: number, u: string, t: string) => `https://detailflow.test/api/coach/unsubscribe?c=${c}&u=${u}&t=${t}`

  it("signature falsifiée, autre personne ou jeton d'un autre système : refusé", async () => {
    const good = makeCoachOptOutToken(A, "u-a", SECRET)
    expect((await unsubPOST(new Request(url(A, "u-b", good), { method: "POST" }))).status).toBe(400)
    expect((await unsubPOST(new Request(url(B, "u-a", good), { method: "POST" }))).status).toBe(400)
    expect((await unsubPOST(new Request(url(A, "u-a", "x".repeat(32)), { method: "POST" }))).status).toBe(400)
    const flow = makeFlowOptOutToken(A, "u-a", SECRET)
    expect((await unsubPOST(new Request(url(A, "u-a", flow), { method: "POST" }))).status).toBe(400)
    expect(await prefsCount()).toBe(0)
  })

  it("GET : page de confirmation, aucune écriture ; POST : envoi du matin arrêté (idempotent)", async () => {
    await choose(A, "u-a", { channel: "email" })
    await choose(B, "u-b", { channel: "email" })
    const link = buildCoachUnsubscribeUrl(A, "u-a")!
    const get = await unsubGET(new Request(link))
    expect(get.status).toBe(200)
    expect(get.headers.get("x-robots-tag")).toMatch(/noindex/)
    expect(await get.text()).toContain('method="post"')
    expect((await getPreferences(A, "u-a")).channel).toBe("email")
    expect((await unsubPOST(new Request(link, { method: "POST" }))).status).toBe(200)
    expect((await unsubPOST(new Request(link, { method: "POST" }))).status).toBe(200)
    expect(await getPreferences(A, "u-a")).toMatchObject({ channel: "none", enabled: true })
    expect((await getPreferences(B, "u-b")).channel).toBe("email")
  })

  it("personne supprimée depuis l'envoi : désinscription confirmée, aucune ligne créée", async () => {
    const link = buildCoachUnsubscribeUrl(A, "u-disparu")!
    const res = await unsubPOST(new Request(link, { method: "POST" }))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain("ni notification ni e-mail")
    expect(await prefsCount()).toBe(0)
  })

  it("en-têtes List-Unsubscribe conformes", () => {
    expect(unsubscribeHeaders("https://x.test/u")).toEqual({
      "List-Unsubscribe": "<https://x.test/u>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    })
    expect(buildCoachUnsubscribeUrl(A, "u-a", { NEXT_PUBLIC_ROOT_DOMAIN: "detailflow.test" })).toBeNull()
  })
})

describe("L110 — migration absente", () => {
  it("carte, gestes, envois et désinscription masqués, sans erreur", async () => {
    const bare = new PGlite()
    await bare.exec(BASE_TABLES)
    await bare.exec(`INSERT INTO companies (id, name, slug) VALUES (1, 'A', 'a'); INSERT INTO "user" (id, email) VALUES ('u-a', 'a@exemple.fr');
      INSERT INTO company_members ("companyId", "userId", role) VALUES (1, 'u-a', 'OWNER');`)
    const saved = holder.db
    holder.db = drizzle(bare, { schema })
    try {
      expect(await card(A, "u-a")).toBeNull()
      expect(await runCoachPass(NOW, deps())).toEqual({ ran: false, reason: "migration_pending" })
      expect(await coachAnswerAction({ level: "debutant" })).toMatchObject({ ok: false })
      expect((await unsubPOST(new Request(buildCoachUnsubscribeUrl(A, "u-a")!, { method: "POST" }))).status).toBe(503)
    } finally {
      holder.db = saved
    }
  })
})
