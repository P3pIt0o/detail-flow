import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { buildCaption, normalizeCaption, toHashtag } from "@/lib/flow/social/caption"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { nextEveningSlot, slotLabel } from "@/lib/flow/social/schedule"
import { getMetaConfig, isSocialPublishingConfigured, MAX_CAPTION_LENGTH } from "@/lib/flow/social/config"

/** L127 — légendes (pack), créneau du soir (changement d'heure), configuration, vocabulaire. */

const pack = getFlowSocialPack()

describe("L127 — légende proposée", () => {
  it("prestation + ville + mots-clés du pack", () => {
    const c = buildCaption(pack, { serviceName: "Lavage complet", city: "Annecy" })
    expect(c.split("\n")).toEqual([
      "Avant / après : Lavage complet à Annecy.",
      "Réservation en ligne, lien dans la bio.",
      "#detailing #lavageauto #annecy",
    ])
  })

  it("mot-clé de la prestation ajouté ; ville avec accents et espaces normalisée", () => {
    const c = buildCaption(pack, { serviceName: "Protection céramique", city: "Saint-Étienne" })
    expect(c).toContain("#ceramique")
    expect(c).toContain("#saintetienne")
    expect(toHashtag("Aix en Provence")).toBe("aixenprovence")
  })

  it("sans prestation ni ville : phrase neutre, pas de trou", () => {
    const c = buildCaption(pack, {})
    expect(c.split("\n")[0]).toBe("Avant / après.")
    expect(c).not.toContain("{")
  })

  it("texte saisi : nettoyé et borné ; vide = légende proposée", () => {
    expect(normalizeCaption("  Bonjour\r\nà tous \u0007 ")).toBe("Bonjour\nà tous")
    expect(normalizeCaption("   ")).toBeNull()
    expect(normalizeCaption(42)).toBeNull()
    expect(normalizeCaption("x".repeat(5000))!.length).toBe(MAX_CAPTION_LENGTH)
  })
})

describe("L127 — créneau du soir (18 h 30, fuseau de l'entreprise)", () => {
  it("le matin : ce soir", () => {
    const now = new Date("2026-11-29T08:00:00Z")
    const slot = nextEveningSlot(now, "Europe/Paris")
    expect(slot.toISOString()).toBe("2026-11-29T17:30:00.000Z")
    expect(slotLabel(slot, now, "Europe/Paris")).toBe("ce soir à 18 h 30")
  })

  it("après 18 h 25 : demain", () => {
    const now = new Date("2026-11-29T17:26:00Z")
    const slot = nextEveningSlot(now, "Europe/Paris")
    expect(slot.toISOString()).toBe("2026-11-30T17:30:00.000Z")
    expect(slotLabel(slot, now, "Europe/Paris")).toBe("demain à 18 h 30")
  })

  it("heure d'été (UTC+2) et jour du changement d'heure", () => {
    expect(nextEveningSlot(new Date("2026-07-01T08:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-07-01T16:30:00.000Z")
    // Passage à l'heure d'été le 29 mars 2026 à 2 h.
    expect(nextEveningSlot(new Date("2026-03-29T00:30:00Z"), "Europe/Paris").toISOString()).toBe("2026-03-29T16:30:00.000Z")
    // Retour à l'heure d'hiver le 25 octobre 2026 : la veille au soir → le 25 à 18 h 30 (UTC+1).
    expect(nextEveningSlot(new Date("2026-10-24T18:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-10-25T17:30:00.000Z")
  })

  it("autre fuseau (Réunion) et fuseau invalide (repli Paris)", () => {
    expect(nextEveningSlot(new Date("2026-11-29T08:00:00Z"), "Indian/Reunion").toISOString()).toBe("2026-11-29T14:30:00.000Z")
    expect(nextEveningSlot(new Date("2026-11-29T08:00:00Z"), "Pas/UnFuseau").toISOString()).toBe("2026-11-29T17:30:00.000Z")
  })
})

describe("L127 — configuration", () => {
  it("sans META_APP_ID / META_APP_SECRET / adresse du site : non configuré", () => {
    expect(isSocialPublishingConfigured({})).toBe(false)
    expect(isSocialPublishingConfigured({ META_APP_ID: "1", META_APP_SECRET: "" , NEXT_PUBLIC_SITE_URL: "https://s.test" })).toBe(false)
    expect(isSocialPublishingConfigured({ META_APP_ID: "1", META_APP_SECRET: "s" })).toBe(false)
    expect(getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://s.test/" })).toEqual({
      appId: "1",
      appSecret: "s",
      siteUrl: "https://s.test",
    })
  })

  it(".env.example documente les deux variables, sans valeur", () => {
    const env = readFileSync(join(process.cwd(), ".env.example"), "utf8")
    expect(env).toMatch(/^META_APP_ID=""$/m)
    expect(env).toMatch(/^META_APP_SECRET=""$/m)
  })
})

function filesUnder(dir: string): string[] {
  const abs = join(process.cwd(), dir)
  return readdirSync(abs).flatMap((f) => {
    const p = join(abs, f)
    return statSync(p).isDirectory() ? filesUnder(join(dir, f)) : [join(dir, f)]
  })
}

describe("L127 — aucun mot métier ni nom de la plateforme hors du pack", () => {
  const files = [
    ...filesUnder("lib/flow/social"),
    ...filesUnder("components/flow/social"),
    ...filesUnder("app/admin/(dashboard)/flow"),
    ...filesUnder("app/api/flow"),
    "app/api/cron/flow-social/route.ts",
  ].filter((f) => !f.endsWith("social/pack.ts"))
  it.each(files)("%s", (f) => {
    const text = readFileSync(join(process.cwd(), f), "utf8")
    expect(text).not.toMatch(/voiture|v[ée]hicule|detailing|detailer|jante|lavage|carrosserie|toilett|DetailFlow|GroomFlow/i)
  })

  it("pack.ts ne fait que choisir le pack actif (une constante)", () => {
    const text = readFileSync(join(process.cwd(), "lib/flow/social/pack.ts"), "utf8")
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "")
    expect(code.match(/detailing/gi)).toHaveLength(3) // import (nom + chemin) + constante
  })

  it("le pack contient bien les textes métier", () => {
    expect(readFileSync(join(process.cwd(), "lib/flow/packs/detailing/social.ts"), "utf8")).toContain("detailing")
  })
})
