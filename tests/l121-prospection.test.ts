import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L121 — prospection pro, sur une VRAIE base PostgreSQL en mémoire avec la
 * vraie migration. API Recherche d'entreprises, géocodage et e-mails simulés.
 */
const { holder, emailMock, geocodeMock } = vi.hoisted(() => ({
  holder: {
    db: null as unknown,
    companyId: 1,
    role: "OWNER" as string,
    rights: new Map<number, boolean>(),
    rightsAsked: [] as Array<[number, string]>,
  },
  emailMock: vi.fn(),
  geocodeMock: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/email/send", () => ({ sendEmail: emailMock }))
vi.mock("@/lib/booking/travel", () => ({ geocodeAddress: geocodeMock }))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (companyId: number, key: string) => {
    holder.rightsAsked.push([companyId, key])
    return key === "pro_prospecting" ? (holder.rights.get(companyId) ?? false) : false
  },
}))
vi.mock("@/lib/admin", () => ({
  // Comme le vrai : rôle hors liste => notFound() (exception).
  requireCompanyMember: async (roles?: string[]) => {
    if (roles && !roles.includes(holder.role)) throw new Error("NEXT_NOT_FOUND")
    return { tenant: { id: holder.companyId }, role: holder.role }
  },
  getCompanyMemberContext: async () => ({ tenant: { id: holder.companyId }, role: holder.role, isSuperAdmin: false }),
}))

import * as schema from "@/lib/db/schema"
import {
  addProspectFromSearchAction,
  createProspectAction,
  deleteProspectAction,
  saveProspectAction,
  searchProsAction,
} from "@/app/admin/(dashboard)/clients/prospects/actions"
import { searchPros } from "@/lib/prospection/search"
import { runProspectFollowups, deliverFollowup } from "@/lib/prospection/followups"
import { listDueReminders } from "@/lib/prospection/store"
import { makeProspectOptOutToken } from "@/lib/prospection/unsubscribe"
import { GET as unsubGET, POST as unsubPOST } from "@/app/api/prospects/unsubscribe/route"
import { GET as exportGET } from "@/app/api/prospects/export/route"

const A = 1
const B = 2
const MIGRATION = readFileSync("scripts/l121-prospection-migration.sql", "utf8")
const SECRET = "test-secret-l121"
// 10:00 à Paris (dans la plage d'envoi 9 h - 19 h).
const NOW = new Date("2026-12-01T09:00:00Z")
let pg: PGlite

const BASE_TABLES = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text NOT NULL, slug text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'ACTIVE',
    email text, address text, "postalCode" text, city text, phone text, "brandPrimary" text, timezone text NOT NULL DEFAULT 'Europe/Paris');
  CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id), "businessName" text, "businessEmail" text,
    "businessAddress" text, "businessLat" numeric, "businessLng" numeric);
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id), name text NOT NULL, description text,
    "basePriceCents" int NOT NULL DEFAULT 0, "sortOrder" int NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true);
`

/** Réponse simulée de l'API (forme documentée, champs superflus tolérés). */
function apiBody() {
  return {
    results: [
      {
        nom_complet: "GARAGE MARTIN",
        statut_diffusion: "O",
        matching_etablissements: [
          { siret: "11111111100011", adresse: "12 RUE DES LILAS 69003 LYON", latitude: "45.7600", longitude: "4.8600", activite_principale: "45.20A", etat_administratif: "A" },
        ],
      },
      {
        nom_complet: "AUTO PLUS",
        statut_diffusion: "O",
        matching_etablissements: [
          { siret: "22222222200022", adresse: "4 AVENUE DU PORT 69007 LYON", latitude: 45.74, longitude: 4.84, activite_principale: "45.20B", liste_enseignes: ["AUTO PLUS SERVICE"] },
        ],
      },
      // Entrepreneur non diffusible : écarté.
      { nom_complet: "[NON-DIFFUSIBLE]", statut_diffusion: "P", matching_etablissements: [{ siret: "33333333300033", latitude: 45.75, longitude: 4.85, activite_principale: "45.20A" }] },
      // Établissement fermé : écarté.
      { nom_complet: "ANCIEN GARAGE", statut_diffusion: "O", matching_etablissements: [{ siret: "44444444400044", latitude: 45.75, longitude: 4.85, activite_principale: "45.20A", etat_administratif: "F" }] },
      // Hors rayon (Paris) : écarté.
      { nom_complet: "LOIN", statut_diffusion: "O", matching_etablissements: [{ siret: "55555555500055", latitude: 48.85, longitude: 2.35, activite_principale: "45.20A" }] },
    ],
    total_results: 5,
  }
}

function apiFetch(opts: { status?: number; body?: unknown; throws?: boolean; hang?: boolean } = {}) {
  return vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
    if (opts.throws) throw new Error("réseau")
    if (opts.hang) {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))
      })
    }
    return new Response(JSON.stringify(opts.body ?? apiBody()), { status: opts.status ?? 200 })
  })
}

const rows = async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows
const prospect = async (id: number) =>
  (await rows<{ company: number; stage: string; followup_status: string | null; followup_reason: string | null; followup_due_at: Date | null; quote_sent_at: Date | null; name: string }>(
    `SELECT "companyId" AS company, stage, followup_status, followup_reason, followup_due_at, quote_sent_at, name FROM prospects WHERE id = $1`,
    [id],
  ))[0]

const base = {
  name: "Loc'Auto",
  contactName: "M. Durand",
  email: "contact@locauto.test",
  phone: "04 78 00 00 00",
  stage: "to_contact",
  followupEnabled: false,
  followupDelayDays: 7,
  followupMessage: "Bonjour,\n\nJe reviens vers vous au sujet du devis.",
}

async function create(companyId: number, input: Record<string, unknown> = base): Promise<number> {
  const prev = holder.companyId
  holder.companyId = companyId
  const r = await createProspectAction(input)
  holder.companyId = prev
  if (!r.ok || !r.id) throw new Error(`création refusée : ${r.message}`)
  return r.id
}

beforeAll(async () => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  process.env.BETTER_AUTH_SECRET = SECRET
  process.env.NEXT_PUBLIC_SITE_URL = "https://app.detailflow.test"
  pg = new PGlite()
  await pg.exec(BASE_TABLES)
  await pg.exec(MIGRATION)
  await pg.exec(MIGRATION) // rejouable
  holder.db = drizzle(pg, { schema })
})

afterAll(() => {
  delete process.env.NOTIFICATIONS_ENABLED
})

beforeEach(async () => {
  holder.companyId = A
  holder.role = "OWNER"
  holder.rights = new Map([
    [A, true],
    [B, true],
  ])
  holder.rightsAsked = []
  emailMock.mockReset()
  emailMock.mockResolvedValue({ ok: true, id: "mail-1" })
  geocodeMock.mockReset()
  geocodeMock.mockResolvedValue({ lat: 45.75, lng: 4.85 })
  await pg.exec(`
    TRUNCATE prospects, prospect_opt_outs, prospect_searches, services, settings, companies RESTART IDENTITY CASCADE;
    INSERT INTO companies (id, name, slug, email, address, "postalCode", city) VALUES
      (1, 'Atelier Julien', 'atelier-a', 'julien@atelier.test', '3 rue Garibaldi', '69003', 'Lyon'),
      (2, 'Brillance B', 'atelier-b', 'b@brillance.test', NULL, NULL, NULL);
    INSERT INTO settings ("companyId", "businessLat", "businessLng") VALUES (1, 45.75, 4.85);
  `)
})

/* ------------------------------------------------------------------ */

describe("droit pro_prospecting contrôlé côté serveur dans chaque action", () => {
  it("sans le droit, toutes les actions sont refusées et rien n'est écrit", async () => {
    const id = await create(A)
    holder.rights.set(A, false)
    const forbidden = { ok: false, message: "La prospection pro n'est pas incluse dans votre offre." }
    expect(await createProspectAction(base)).toEqual(forbidden)
    expect(await saveProspectAction(id, { ...base, name: "Modifié" })).toEqual(forbidden)
    expect(await deleteProspectAction(id)).toEqual(forbidden)
    expect(await searchProsAction("garages", 10)).toEqual(forbidden)
    expect(await addProspectFromSearchAction("11111111100011")).toEqual(forbidden)
    expect((await prospect(id)).name).toBe("Loc'Auto")
    expect(await rows(`SELECT 1 FROM prospect_searches`)).toHaveLength(0)
    expect(holder.rightsAsked.every(([c, k]) => c === A && k === "pro_prospecting")).toBe(true)
  })

  it("un employé est refusé (actions réservées au gérant)", async () => {
    const id = await create(A)
    holder.role = "EMPLOYEE"
    await expect(createProspectAction(base)).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(saveProspectAction(id, base)).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(deleteProspectAction(id)).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(searchProsAction("garages", 10)).rejects.toThrow("NEXT_NOT_FOUND")
    expect((await exportGET()).status).toBe(403)
  })

  it("export refusé sans le droit", async () => {
    holder.rights.set(A, false)
    expect((await exportGET()).status).toBe(403)
  })
})

describe("tenant B ne voit ni ne touche les prospects du tenant A", () => {
  it("B ne modifie ni ne supprime une fiche de A, même avec son id", async () => {
    const idA = await create(A)
    holder.companyId = B
    expect((await saveProspectAction(idA, { ...base, name: "Piraté" })).ok).toBe(false)
    expect((await deleteProspectAction(idA)).ok).toBe(false)
    const p = await prospect(idA)
    expect(p.name).toBe("Loc'Auto")
    expect(p.company).toBe(A)
  })

  it("l'export de B ne contient que ses prospects", async () => {
    await create(A, { ...base, name: "Prospect de A" })
    await create(B, { ...base, name: "Prospect de B" })
    holder.companyId = B
    const csv = await (await exportGET()).text()
    expect(csv).toContain("Prospect de B")
    expect(csv).not.toContain("Prospect de A")
  })

  it("rappels du jour : B ne voit pas ceux de A", async () => {
    await create(A, { ...base, nextAction: "Repasser", nextActionDate: "2026-12-01" })
    expect((await listDueReminders(B, "2026-12-01")).items).toHaveLength(0)
    expect((await listDueReminders(A, "2026-12-01")).items.map((r) => r.nextAction)).toEqual(["Repasser"])
  })

  it("B ne peut pas ajouter un résultat de recherche de A", async () => {
    await searchPros(A, "garages", 10, { fetchImpl: apiFetch(), now: NOW })
    holder.companyId = B
    const r = await addProspectFromSearchAction("11111111100011")
    expect(r.ok).toBe(false)
    expect(await rows(`SELECT 1 FROM prospects`)).toHaveLength(0)
  })

  it("la désinscription d'une adresse chez A n'empêche pas B de relancer cette adresse", async () => {
    const t = makeProspectOptOutToken(A, "contact@locauto.test", SECRET)
    await unsubPOST(new Request(`https://app.detailflow.test/api/prospects/unsubscribe?c=1&k=contact%40locauto.test&t=${t}`, { method: "POST" }))
    expect(await rows(`SELECT "companyId" FROM prospect_opt_outs`)).toEqual([{ companyId: A }])
  })
})

describe("recherche de pros (API simulée)", () => {
  it("lit la réponse, écarte non diffusibles, fermés et hors rayon, trie par distance", async () => {
    const f = apiFetch()
    const r = await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.results.map((x) => x.siret)).toEqual(["11111111100011", "22222222200022"])
    expect(r.results[1].name).toBe("AUTO PLUS SERVICE")
    expect(r.results.every((x) => !("email" in x))).toBe(true)
    const url = new URL(String(f.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe("https://recherche-entreprises.api.gouv.fr/near_point")
    expect(url.searchParams.get("activite_principale")).toBe("45.20A,45.20B")
    expect(url.searchParams.get("radius")).toBe("10")
    expect(geocodeMock).not.toHaveBeenCalled() // coordonnées déjà enregistrées
  })

  it("cache 24 h : la même recherche ne rappelle pas l'API ; elle est rappelée après 24 h", async () => {
    const f = apiFetch()
    await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })
    const again = await searchPros(A, "garages", 10, { fetchImpl: f, now: new Date(NOW.getTime() + 3600_000) })
    expect(again.ok && again.cached).toBe(true)
    expect(f).toHaveBeenCalledTimes(1)
    await searchPros(A, "garages", 10, { fetchImpl: f, now: new Date(NOW.getTime() + 25 * 3600_000) })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it("le cache est propre à chaque entreprise", async () => {
    const f = apiFetch()
    await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })
    await searchPros(B, "garages", 10, { fetchImpl: f, now: NOW, geocode: async () => ({ lat: 45.75, lng: 4.85 }) })
    expect(f).toHaveBeenCalledTimes(1 + 0) // B n'a pas d'adresse : aucun appel
    const rB = await searchPros(B, "garages", 10, { fetchImpl: f, now: NOW })
    expect(rB).toEqual({ ok: false, reason: "no_origin" })
  })

  it("erreur HTTP, réponse inattendue, réseau coupé, délai dépassé : message propre, rien en cache", async () => {
    for (const f of [apiFetch({ status: 500 }), apiFetch({ body: { foo: 1 } }), apiFetch({ throws: true })]) {
      expect(await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })).toEqual({ ok: false, reason: "unavailable" })
    }
    expect(await rows(`SELECT 1 FROM prospect_searches WHERE results IS NOT NULL`)).toHaveLength(0)
  })

  it("délai dépassé : l'appel est abandonné", async () => {
    const { fetchNearbyCompanies } = await import("@/lib/prospection/search-api")
    const r = await fetchNearbyCompanies({ origin: { lat: 45.75, lng: 4.85 }, radiusKm: 10, naf: ["45.20A"] }, apiFetch({ hang: true }), 20)
    expect(r).toEqual({ ok: false, reason: "timeout" })
  })

  it("limite d'appels : 30 par heure et par entreprise, puis refus sans appel", async () => {
    const f = apiFetch({ status: 500 }) // échecs : jamais en cache, chaque essai compte
    for (let i = 0; i < 30; i++) await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })
    expect(f).toHaveBeenCalledTimes(30)
    expect(await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })).toEqual({ ok: false, reason: "rate_limited" })
    expect(f).toHaveBeenCalledTimes(30)
    // B n'est pas pénalisé par A.
    await pg.exec(`INSERT INTO settings ("companyId", "businessLat", "businessLng") VALUES (2, 45.75, 4.85)`)
    expect((await searchPros(B, "garages", 10, { fetchImpl: apiFetch(), now: NOW })).ok).toBe(true)
    // Une heure plus tard, A peut rechercher à nouveau.
    expect((await searchPros(A, "garages", 10, { fetchImpl: apiFetch(), now: new Date(NOW.getTime() + 3601_000) })).ok).toBe(true)
  })

  it("sans coordonnées, l'adresse de l'entreprise est géocodée ; introuvable → message vers les paramètres", async () => {
    await pg.exec(`UPDATE settings SET "businessLat" = NULL, "businessLng" = NULL`)
    const f = apiFetch()
    expect((await searchPros(A, "garages", 10, { fetchImpl: f, now: NOW })).ok).toBe(true)
    expect(geocodeMock).toHaveBeenCalledWith("3 rue Garibaldi, 69003 Lyon")
    geocodeMock.mockResolvedValue(null)
    expect(await searchPros(A, "dealers", 10, { fetchImpl: f, now: NOW })).toEqual({ ok: false, reason: "no_origin" })
  })

  it("entrées invalides refusées (type ou rayon hors liste)", async () => {
    expect(await searchPros(A, "banques", 10, { now: NOW })).toEqual({ ok: false, reason: "invalid" })
    expect(await searchPros(A, "garages", 100, { now: NOW })).toEqual({ ok: false, reason: "invalid" })
  })

  it("« Ajouter à ma liste » reprend les données du serveur, une seule fois", async () => {
    // L'action lit le cache avec l'heure réelle : la recherche doit être récente.
    await searchPros(A, "garages", 10, { fetchImpl: apiFetch(), now: new Date() })
    const r = await addProspectFromSearchAction("11111111100011")
    expect(r.ok).toBe(true)
    const p = await prospect(r.id!)
    expect(p.name).toBe("GARAGE MARTIN")
    expect(p.stage).toBe("to_contact")
    expect((await addProspectFromSearchAction("11111111100011")).message).toBe("Déjà dans votre liste.")
    expect((await addProspectFromSearchAction("99999999900099")).ok).toBe(false)
    const again = await searchPros(A, "garages", 10, { fetchImpl: apiFetch(), now: new Date() })
    expect(again.ok && again.results.find((x) => x.siret === "11111111100011")?.inList).toBe(true)
  })

  it("vitrage : filtre sur le nom", async () => {
    const body = { results: [{ nom_complet: "FRANCE PARE-BRISE LYON", statut_diffusion: "O", siege: { siret: "66666666600066", latitude: 45.75, longitude: 4.85, activite_principale: "45.20A" } }, ...apiBody().results] }
    const r = await searchPros(A, "glass", 10, { fetchImpl: apiFetch({ body }), now: NOW })
    expect(r.ok && r.results.map((x) => x.name)).toEqual(["FRANCE PARE-BRISE LYON"])
  })
})

describe("étapes et relance unique après devis", () => {
  it("validation : relance sans e-mail refusée, délai hors 2-30 refusé", async () => {
    expect((await createProspectAction({ ...base, email: "", followupEnabled: true })).ok).toBe(false)
    expect((await createProspectAction({ ...base, followupDelayDays: 1 })).ok).toBe(false)
    expect((await createProspectAction({ ...base, followupDelayDays: 31 })).ok).toBe(false)
    expect((await createProspectAction({ ...base, stage: "gagné" })).ok).toBe(false)
  })

  it("passage à « Devis envoyé » avec relance cochée : prévue à J+7, envoyée une seule fois", async () => {
    const id = await create(A)
    expect((await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })).ok).toBe(true)
    const p = await prospect(id)
    expect(p.followup_status).toBe("pending")
    const due = new Date(p.followup_due_at as unknown as string)
    await pg.query(`UPDATE prospects SET followup_due_at = $2, quote_sent_at = $3 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString(), new Date(NOW.getTime() - 7 * 86400000).toISOString()])
    expect(due.getTime()).toBeGreaterThan(Date.now() + 6 * 86400000)

    // Deux passes concurrentes : un seul e-mail.
    const [r1, r2] = await Promise.all([runProspectFollowups(NOW), runProspectFollowups(NOW)])
    expect((r1.sent ?? 0) + (r2.sent ?? 0)).toBe(1)
    expect(emailMock).toHaveBeenCalledTimes(1)
    const mail = emailMock.mock.calls[0][0]
    expect(mail.to).toBe("contact@locauto.test")
    expect(mail.fromName).toBe("Atelier Julien")
    expect(mail.replyTo).toBe("julien@atelier.test")
    expect(mail.html).toContain("/api/prospects/unsubscribe?c=1&amp;k=contact%40locauto.test&amp;t=")
    expect(mail.html).toContain("a noté votre adresse professionnelle")
    expect(mail.html).toContain("3 rue Garibaldi, 69003 Lyon")
    expect((await prospect(id)).followup_status).toBe("sent")

    // Passe suivante : rien de plus. Ré-enregistrer la fiche ne réarme pas la relance.
    await runProspectFollowups(new Date(NOW.getTime() + 86400000))
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true, note: "rappel" })
    expect((await prospect(id)).followup_status).toBe("sent")
    expect(emailMock).toHaveBeenCalledTimes(1)
  })

  it("étape changée avant l'échéance : relance annulée, aucun envoi", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await saveProspectAction(id, { ...base, stage: "client", followupEnabled: true })
    expect((await prospect(id)).followup_status).toBe("cancelled")
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    await runProspectFollowups(NOW)
    expect(emailMock).not.toHaveBeenCalled()
  })

  it("étape changée en base entre la sélection et l'envoi : la prise échoue", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2, stage = 'interested' WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    expect(await deliverFollowup(A, id, NOW)).toBe("not_claimed")
    expect(emailMock).not.toHaveBeenCalled()
  })

  it("droit perdu entre-temps : relance annulée sans envoi", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    holder.rights.set(A, false)
    await runProspectFollowups(NOW)
    expect(emailMock).not.toHaveBeenCalled()
    expect(await prospect(id)).toMatchObject({ followup_status: "cancelled", followup_reason: "no_right" })
  })

  it("interrupteur NOTIFICATIONS_ENABLED éteint : aucune lecture, aucun envoi", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    process.env.NOTIFICATIONS_ENABLED = "false"
    try {
      expect(await runProspectFollowups(NOW)).toEqual({ ran: false, reason: "disabled" })
    } finally {
      process.env.NOTIFICATIONS_ENABLED = "true"
    }
    expect(emailMock).not.toHaveBeenCalled()
    expect((await prospect(id)).followup_status).toBe("pending")
  })

  it("hors 9 h - 19 h : la relance attend la passe suivante", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    await runProspectFollowups(new Date("2026-12-01T22:00:00Z"))
    expect(emailMock).not.toHaveBeenCalled()
    expect((await prospect(id)).followup_status).toBe("pending")
  })

  it("échec d'envoi : « failed », jamais renvoyée", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    emailMock.mockResolvedValue({ ok: false, error: "x" })
    await runProspectFollowups(NOW)
    await runProspectFollowups(new Date(NOW.getTime() + 3600_000))
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(await prospect(id)).toMatchObject({ followup_status: "failed", followup_reason: "send_failed" })
  })

  it("aucune adresse de réponse pour l'entreprise : aucun envoi anonyme", async () => {
    await pg.exec(`UPDATE companies SET email = NULL WHERE id = 1`)
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    await runProspectFollowups(NOW)
    expect(emailMock).not.toHaveBeenCalled()
    expect((await prospect(id)).followup_reason).toBe("no_sender")
  })
})

describe("désinscription", () => {
  const url = (c: number, k: string, t: string) =>
    `https://app.detailflow.test/api/prospects/unsubscribe?c=${c}&k=${encodeURIComponent(k)}&t=${t}`

  it("GET n'écrit rien ; POST enregistre, idempotent ; plus aucun envoi", async () => {
    const id = await create(A)
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    const t = makeProspectOptOutToken(A, "contact@locauto.test", SECRET)
    const get = await unsubGET(new Request(url(A, "contact@locauto.test", t)))
    expect(get.status).toBe(200)
    expect(await rows(`SELECT 1 FROM prospect_opt_outs`)).toHaveLength(0)
    expect((await unsubPOST(new Request(url(A, "contact@locauto.test", t), { method: "POST" }))).status).toBe(200)
    expect((await unsubPOST(new Request(url(A, "contact@locauto.test", t), { method: "POST" }))).status).toBe(200)
    expect(await rows(`SELECT 1 FROM prospect_opt_outs`)).toHaveLength(1)
    expect(await prospect(id)).toMatchObject({ followup_status: "cancelled", followup_reason: "opted_out" })
    // Même si la relance est réarmée (nouveau devis), l'opposition est respectée à l'envoi.
    await saveProspectAction(id, { ...base, stage: "interested" })
    await saveProspectAction(id, { ...base, stage: "quote_sent", followupEnabled: true })
    await pg.query(`UPDATE prospects SET followup_due_at = $2 WHERE id = $1`, [id, new Date(NOW.getTime() - 1000).toISOString()])
    await runProspectFollowups(NOW)
    expect(emailMock).not.toHaveBeenCalled()
  })

  it("opposition conservée même si la fiche est supprimée", async () => {
    const id = await create(A)
    const t = makeProspectOptOutToken(A, "contact@locauto.test", SECRET)
    await unsubPOST(new Request(url(A, "contact@locauto.test", t), { method: "POST" }))
    await deleteProspectAction(id)
    expect(await rows(`SELECT email FROM prospect_opt_outs WHERE "companyId" = 1`)).toEqual([{ email: "contact@locauto.test" }])
  })

  it("jeton falsifié, d'un autre tenant ou d'une autre adresse : refusé, rien écrit", async () => {
    const tA = makeProspectOptOutToken(A, "contact@locauto.test", SECRET)
    for (const u of [
      url(A, "contact@locauto.test", "x".repeat(32)),
      url(B, "contact@locauto.test", tA),
      url(A, "autre@locauto.test", tA),
      url(A, "contact@locauto.test", makeProspectOptOutToken(A, "contact@locauto.test", "autre-secret")),
    ]) {
      expect((await unsubPOST(new Request(u, { method: "POST" }))).status).toBe(400)
      expect((await unsubGET(new Request(u))).status).toBe(400)
    }
    expect(await rows(`SELECT 1 FROM prospect_opt_outs`)).toHaveLength(0)
  })

  it("un jeton de désinscription Flow (L130) ne vaut pas ici", async () => {
    const { makeFlowOptOutToken } = await import("@/lib/flow/automation/unsubscribe")
    const flowToken = makeFlowOptOutToken(A, "contact@locauto.test", SECRET)
    expect((await unsubPOST(new Request(url(A, "contact@locauto.test", flowToken), { method: "POST" }))).status).toBe(400)
  })
})

describe("migration", () => {
  it("additive et idempotente : aucun DROP, RENAME, ALTER TYPE ; IF NOT EXISTS partout", () => {
    const code = MIGRATION.replace(/--.*$/gm, "")
    expect(code).not.toMatch(/\bDROP\b|\bRENAME\b|\bALTER\b|DELETE\s+FROM|\bUPDATE\s+"?\w|\bTRUNCATE\b/i)
    const creates = MIGRATION.match(/CREATE (UNIQUE )?(TABLE|INDEX)/g) ?? []
    const idempotent = MIGRATION.match(/CREATE (UNIQUE )?(TABLE|INDEX) IF NOT EXISTS/g) ?? []
    expect(creates.length).toBeGreaterThan(0)
    expect(idempotent.length).toBe(creates.length)
    expect(MIGRATION).toMatch(/REFERENCES "companies"\("id"\) ON DELETE CASCADE/)
  })

  it("supprimer une entreprise supprime ses prospects (cascade)", async () => {
    await create(B)
    await pg.exec(`DELETE FROM settings WHERE "companyId" = 2; DELETE FROM companies WHERE id = 2`)
    expect(await rows(`SELECT 1 FROM prospects WHERE "companyId" = 2`)).toHaveLength(0)
  })
})
