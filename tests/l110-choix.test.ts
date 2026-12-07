import { describe, expect, it } from "vitest"
import { addDaysYmd, allowedThemes, NO_SIGNALS, seasonOf, selectTip, type CoachHistoryEntry, type SelectInput } from "@/lib/coach/select"
import { parseCoachPreferences, type CoachTip } from "@/lib/coach/types"

/** L110 — choix du conseil du jour (règles pures). */

function tip(id: string, over: Partial<CoachTip> = {}): CoachTip {
  return {
    id,
    theme: "technique",
    level: "tous",
    place: "tous",
    signal: null,
    season: null,
    title: id,
    lines: ["a", "b", "c"],
    action: "/admin/prestations",
    actionLabel: "Voir",
    ...over,
  }
}

const TIPS: CoachTip[] = [
  tip("argent-impaye-1", { theme: "argent", signal: "impayes" }),
  tip("argent-impaye-2", { theme: "argent", signal: "impayes" }),
  tip("argent-prix", { theme: "argent" }),
  tip("clients-agenda-1", { theme: "clients", signal: "agenda_vide" }),
  tip("pub-agenda-1", { theme: "publicite", signal: "agenda_vide" }),
  tip("clients-avis-1", { theme: "clients", signal: "peu_avis" }),
  tip("clients-garage", { theme: "clients" }),
  tip("pub-flyers", { theme: "publicite" }),
  tip("tech-deb", { level: "debutant" }),
  tip("tech-conf", { level: "confirme" }),
  tip("tech-tous"),
  tip("tech-domicile", { place: "domicile" }),
  tip("tech-atelier", { place: "atelier" }),
  tip("tech-hiver", { season: "hiver" }),
  tip("tech-ete", { season: "ete" }),
  tip("prod-1", { theme: "produits" }),
  tip("prod-2", { theme: "produits" }),
]

const TODAY = "2026-12-03" // hiver

function input(over: Partial<SelectInput> = {}): SelectInput {
  return {
    tips: TIPS,
    today: TODAY,
    level: "debutant",
    disabledThemes: [],
    isEmployee: false,
    signals: { ...NO_SIGNALS },
    place: { mobile: true, workshop: false },
    history: [],
    ...over,
  }
}

const h = (day: string, tipId: string, over: Partial<CoachHistoryEntry> = {}): CoachHistoryEntry => ({
  day,
  tipId,
  theme: TIPS.find((t) => t.id === tipId)?.theme ?? "technique",
  reason: "rotation",
  feedback: null,
  ...over,
})

describe("L110 — priorités", () => {
  it("impayés d'abord, puis agenda vide, puis peu d'avis", () => {
    const all = { impayes: true, agenda_vide: true, peu_avis: true }
    expect(selectTip(input({ signals: all }))).toMatchObject({ reason: "impayes", tip: { theme: "argent", signal: "impayes" } })
    expect(selectTip(input({ signals: { ...all, impayes: false } }))?.reason).toBe("agenda_vide")
    expect(selectTip(input({ signals: { ...NO_SIGNALS, peu_avis: true } }))).toMatchObject({ reason: "peu_avis", tip: { id: "clients-avis-1" } })
  })

  it("un même thème urgent n'est jamais proposé deux jours de suite", () => {
    const history = [h(addDaysYmd(TODAY, -1), "argent-impaye-1", { reason: "impayes" })]
    const r = selectTip(input({ signals: { ...NO_SIGNALS, impayes: true }, history }))
    expect(r?.tip.theme).not.toBe("argent")
    // Après un conseil ordinaire, l'urgence revient.
    const later = [h(addDaysYmd(TODAY, -2), "argent-impaye-1", { reason: "impayes" }), h(addDaysYmd(TODAY, -1), "tech-tous")]
    expect(selectTip(input({ signals: { ...NO_SIGNALS, impayes: true }, history: later }))?.reason).toBe("impayes")
  })

  /** Assez de conseils urgents pour observer l'alternance sur 14 jours. */
  const MANY_URGENT = [
    ...TIPS,
    ...(["impayes", "agenda_vide", "peu_avis"] as const).flatMap((signal) =>
      Array.from({ length: 7 }, (_, i) => tip(`${signal}-${i}`, { theme: signal === "impayes" ? "argent" : "clients", signal })),
    ),
  ]

  it("agenda vide durable : un jour sur deux au plus, tous les thèmes continuent de tourner", () => {
    const history: CoachHistoryEntry[] = []
    for (let i = 0; i < 14; i++) {
      const day = addDaysYmd(TODAY, i)
      const r = selectTip(input({ tips: MANY_URGENT, today: day, history, signals: { ...NO_SIGNALS, agenda_vide: true } }))!
      expect(r.reason === "agenda_vide", day).toBe(i % 2 === 0)
      history.push(h(day, r.tip.id, { reason: r.reason, theme: r.tip.theme }))
    }
    expect(new Set(history.map((e) => e.theme))).toEqual(new Set(["clients", "publicite", "argent", "technique", "produits"]))
  })

  it("plusieurs situations durables : chacune revient à son tour sur 14 jours", () => {
    const history: CoachHistoryEntry[] = []
    for (let i = 0; i < 14; i++) {
      const day = addDaysYmd(TODAY, i)
      const r = selectTip(input({ tips: MANY_URGENT, today: day, history, signals: { impayes: true, agenda_vide: true, peu_avis: true } }))!
      history.push(h(day, r.tip.id, { reason: r.reason }))
    }
    const urgent = history.filter((_, i) => i % 2 === 0).map((e) => e.reason)
    expect(urgent.slice(0, 6)).toEqual(["impayes", "agenda_vide", "peu_avis", "impayes", "agenda_vide", "peu_avis"])
  })

  it("saison : un conseil de la saison en cours, jamais celui d'une autre saison", () => {
    const r = selectTip(input())
    expect(r).toMatchObject({ reason: "saison", tip: { id: "tech-hiver" } })
    for (let i = 0; i < 40; i++) {
      const day = addDaysYmd(TODAY, i)
      expect(selectTip(input({ today: day }))?.tip.id).not.toBe("tech-ete")
    }
    expect(selectTip(input({ today: "2026-07-10" }))?.tip.id).toBe("tech-ete")
  })

  it("saison au plus un jour sur deux, une seule fois par saison", () => {
    const yesterday = [h(addDaysYmd(TODAY, -1), "tech-hiver", { reason: "saison" })]
    expect(selectTip(input({ history: yesterday }))?.reason).toBe("rotation")
    const before = [h(addDaysYmd(TODAY, -5), "tech-hiver", { reason: "saison" })]
    expect(selectTip(input({ history: before }))?.reason).toBe("rotation")
  })

  it("les signaux ne s'affichent jamais hors de leur situation (rotation sans conseil de signal)", () => {
    const history = [h(addDaysYmd(TODAY, -1), "tech-hiver", { reason: "saison" })]
    for (let i = 0; i < 30; i++) {
      const day = addDaysYmd(TODAY, i)
      const r = selectTip(input({ history: [...history], today: day }))
      expect(r?.tip.signal).toBeNull()
      if (r) history.push(h(day, r.tip.id, { reason: r.reason }))
    }
  })
})

describe("L110 — rotation et répétition", () => {
  it("aucun conseil répété avant d'avoir épuisé son thème", () => {
    const history: CoachHistoryEntry[] = []
    let day = TODAY
    const seenByTheme = new Map<string, string[]>()
    for (let i = 0; i < 40; i++) {
      const r = selectTip(input({ today: day, history, disabledThemes: ["clients", "publicite", "argent"] }))!
      const seen = seenByTheme.get(r.tip.theme) ?? []
      const themeSize = TIPS.filter(
        (t) => t.theme === r.tip.theme && t.signal === null && (t.season === null || t.season === seasonOf(day)) && t.level !== "confirme" && t.place !== "atelier",
      ).length
      if (seen.length < themeSize) expect(seen, `${day} ${r.tip.id}`).not.toContain(r.tip.id)
      seenByTheme.set(r.tip.theme, seen.length >= themeSize ? [r.tip.id] : [...seen, r.tip.id])
      history.push(h(day, r.tip.id, { reason: r.reason }))
      day = addDaysYmd(day, 1)
    }
  })

  it("rotation : le thème change chaque jour", () => {
    const history = [h(addDaysYmd(TODAY, -1), "tech-tous"), h(addDaysYmd(TODAY, -2), "tech-hiver", { reason: "saison" })]
    expect(selectTip(input({ history }))?.tip.theme).toBe("produits")
  })

  it("thèmes coupés : jamais proposés, même en cas d'urgence", () => {
    const r = selectTip(input({ disabledThemes: ["argent"], signals: { ...NO_SIGNALS, impayes: true } }))
    expect(r?.tip.theme).not.toBe("argent")
    for (let i = 0; i < 20; i++) {
      expect(selectTip(input({ today: addDaysYmd(TODAY, i), disabledThemes: ["technique", "clients", "publicite", "argent"] }))?.tip.theme).toBe("produits")
    }
  })

  it("tous les thèmes coupés : aucun conseil", () => {
    expect(selectTip(input({ disabledThemes: ["clients", "publicite", "argent", "technique", "produits"] }))).toBeNull()
  })
})

describe("L110 — personnalisation", () => {
  const onlyTech = { disabledThemes: ["clients", "publicite", "argent", "produits"] as const }
  const ids = (over: Partial<SelectInput>) => {
    const out = new Set<string>()
    const history: CoachHistoryEntry[] = []
    let day = "2026-10-01" // automne : aucun conseil de saison technique
    for (let i = 0; i < 20; i++) {
      const r = selectTip(input({ ...onlyTech, disabledThemes: [...onlyTech.disabledThemes], today: day, history, ...over }))
      if (r) {
        out.add(r.tip.id)
        history.push(h(day, r.tip.id, { reason: r.reason }))
      }
      day = addDaysYmd(day, 1)
    }
    return out
  }

  it("niveau : débutant par défaut, confirmé seulement si choisi", () => {
    expect(ids({ level: null })).not.toContain("tech-conf")
    expect(ids({ level: "debutant" })).toContain("tech-deb")
    const conf = ids({ level: "confirme" })
    expect(conf).toContain("tech-conf")
    expect(conf).not.toContain("tech-deb")
  })

  it("lieu : domicile seulement si l'entreprise se déplace, atelier seulement si elle en a un", () => {
    const mobile = ids({ place: { mobile: true, workshop: false } })
    expect(mobile).toContain("tech-domicile")
    expect(mobile).not.toContain("tech-atelier")
    const workshop = ids({ place: { mobile: false, workshop: true } })
    expect(workshop).toContain("tech-atelier")
    expect(workshop).not.toContain("tech-domicile")
  })

  it("employé : jamais clients, publicité ni argent, aucun signal d'argent", () => {
    expect(allowedThemes([], true)).toEqual(["technique", "produits"])
    for (let i = 0; i < 20; i++) {
      const r = selectTip(input({ isEmployee: true, today: addDaysYmd(TODAY, i), signals: { impayes: true, agenda_vide: true, peu_avis: true } }))
      expect(["technique", "produits"]).toContain(r?.tip.theme)
      expect(r?.reason).not.toMatch(/impayes|agenda_vide|peu_avis/)
    }
  })
})

describe("L110 — « Plus tard » et « Pas pour moi »", () => {
  const only = { disabledThemes: ["clients", "publicite", "argent", "technique"] as const }

  it("« Pas pour moi » : plus jamais ce conseil", () => {
    const history = [h("2026-01-01", "prod-1", { feedback: "pas_pour_moi" })]
    for (let i = 0; i < 10; i++) {
      expect(selectTip(input({ disabledThemes: [...only.disabledThemes], today: addDaysYmd(TODAY, i), history }))?.tip.id).toBe("prod-2")
    }
  })

  it("« Plus tard » : masqué, reproposé au plus tôt 3 jours après", () => {
    const refusedBoth = [h(addDaysYmd(TODAY, -10), "prod-2", { feedback: "pas_pour_moi" })]
    const later = (daysAgo: number) => [...refusedBoth, h(addDaysYmd(TODAY, -daysAgo), "prod-1", { feedback: "plus_tard" })]
    const run = (daysAgo: number) => selectTip(input({ disabledThemes: [...only.disabledThemes], history: later(daysAgo) }))
    expect(run(1)).toBeNull()
    expect(run(2)).toBeNull()
    expect(run(3)?.tip.id).toBe("prod-1")
  })
})

describe("L110 — réglages reçus du navigateur", () => {
  it("valeurs connues seulement", () => {
    const ok = { enabled: true, level: "confirme", channel: "email", hour: 9, disabledThemes: ["argent"] }
    expect(parseCoachPreferences(ok)).toEqual(ok)
    expect(parseCoachPreferences({ ...ok, hour: 3 })).toBeNull()
    expect(parseCoachPreferences({ ...ok, channel: "sms" })).toBeNull()
    expect(parseCoachPreferences({ ...ok, level: "expert" })).toBeNull()
    expect(parseCoachPreferences({ ...ok, disabledThemes: ["argent", "pirate"] })).toBeNull()
    expect(parseCoachPreferences({ ...ok, enabled: "oui" })).toBeNull()
    expect(parseCoachPreferences(null)).toBeNull()
  })
})
