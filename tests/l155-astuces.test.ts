import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { chooseWeekTip, momentTip, pickWeekCard, surchargeExists } from "@/lib/flow/tips/choose"
import { applyAnswer, EMPTY_TIPS_STATE, markSeen, parseTipAnswer, previousWeekKey, tipId, weekKeyOf, type FlowTipsPack, type TipsState } from "@/lib/flow/tips/model"
import { matchesQuery } from "@/lib/flow/tips/search"
import { detailingTips } from "@/lib/flow/packs/detailing/tips"
import { debriefFollowUp } from "@/lib/flow/debrief/model"
import { detailingDebrief, detailingPractices } from "@/lib/flow/packs/detailing/daily"
import { getFlowGuide, getFlowTipsPack } from "@/lib/flow/packs"
import { PracticesView } from "@/components/flow/practices-view"
import { buildPlusGroups } from "@/lib/admin/nav"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const state = (o: Partial<TipsState> = {}): TipsState => ({ ...EMPTY_TIPS_STATE, ...o })
const none = { issueCounts: {}, serviceNames: [], month: 7 }

// Pack de test sans aucun mot de métier.
const tip = (theme: string, titre: string, declencheur: string) => ({ theme, titre, texte: `Texte ${titre}`, declencheur })
const toy: FlowTipsPack = {
  tips: [tip("alpha", "Un", "d1"), tip("beta", "Deux", "d2"), tip("gamma", "Trois", "d3"), tip("alpha", "Quatre", "d4")],
  triggers: { s1: ["d2"], s2: ["d3"], s3: ["d4"] },
  beginnerTips: ["Trois"],
  seasonThemes: { 7: ["alpha"] },
  serviceThemes: [{ words: ["zeta"], themes: ["gamma"] }],
  surchargeNameWords: { s1: ["plus"] },
  texts: detailingTips.texts,
}

describe("L155 — choix de l'astuce de la semaine", () => {
  it("suit les soucis de la semaine précédente", () => {
    expect(chooseWeekTip(toy, state(), { ...none, issueCounts: { s1: 2 } })?.titre).toBe("Deux")
  })
  it("sans donnée : astuce pour débuter", () => {
    expect(chooseWeekTip(toy, state(), { ...none, month: 3 })?.titre).toBe("Trois")
  })
  it("prestations faites puis saison", () => {
    expect(chooseWeekTip(toy, state(), { ...none, serviceNames: ["Zéta complet"], month: 7 })?.titre).toBe("Trois")
    expect(chooseWeekTip(toy, state(), { ...none, month: 7 })?.titre).toBe("Un")
  })
  it("une par semaine : même carte toute la semaine, nouvelle la semaine suivante", () => {
    const w1 = pickWeekCard(toy, state(), "2026-12-07", () => ({ ...none, issueCounts: { s1: 1 } }))
    expect(w1.tip?.titre).toBe("Deux")
    expect(w1.changed).toBe(true)
    const again = pickWeekCard(toy, w1.state, "2026-12-07", () => ({ ...none, issueCounts: { s2: 9 } }))
    expect(again.tip?.titre).toBe("Deux")
    expect(again.changed).toBe(false)
    const after = applyAnswer(w1.state, w1.tip!, "useful")
    expect(pickWeekCard(toy, after, "2026-12-07", () => none).tip).toBeNull()
    expect(pickWeekCard(toy, after, "2026-12-14", () => ({ ...none, issueCounts: { s1: 1 } })).tip?.titre).not.toBe("Deux")
  })
  it("jamais une astuce déjà vue, jamais un thème écarté", () => {
    const s = state({ seen: [tipId(toy.tips[1])], dismissedThemes: ["alpha"] })
    expect(chooseWeekTip(toy, s, { ...none, issueCounts: { s1: 5 } })?.titre).toBe("Trois")
  })
  it("banque épuisée → rien", () => {
    expect(chooseWeekTip(toy, state({ seen: toy.tips.map(tipId) }), none)).toBeNull()
  })
  it("croix : masquée jusqu'à lundi sans être « vue » ; interrupteur coupé : rien", () => {
    const w = pickWeekCard(toy, state(), "2026-12-07", () => none)
    const closed = applyAnswer(w.state, w.tip!, "close")
    expect(closed.seen).toEqual([])
    expect(pickWeekCard(toy, closed, "2026-12-07", () => none).tip).toBeNull()
    expect(pickWeekCard(toy, closed, "2026-12-14", () => none).tip).not.toBeNull()
    expect(pickWeekCard(toy, state({ enabled: false }), "2026-12-07", () => none).tip).toBeNull()
  })
  it("semaine : lundi dans le fuseau de l'entreprise", () => {
    expect(weekKeyOf(new Date("2026-12-06T23:30:00Z"), "Europe/Paris")).toBe("2026-12-07")
    expect(weekKeyOf(new Date("2026-12-06T12:00:00Z"), "Europe/Paris")).toBe("2026-11-30")
    expect(weekKeyOf(new Date("2026-12-09T12:00:00Z"), "n'importe quoi")).toBe("2026-12-07")
    expect(previousWeekKey("2026-12-07")).toBe("2026-11-30")
  })
})

describe("L155 — astuce au bon moment", () => {
  it("une ligne, pour le premier souci qui en a une ; pas de doublon à la 2e visite", () => {
    const first = momentTip(toy, state(), ["s9", "s2", "s1"])
    expect(first?.titre).toBe("Trois")
    const s = markSeen(state(), first!)
    expect(momentTip(toy, s, ["s2"])).toBeNull()
    expect(momentTip(toy, s, ["s2", "s1"])?.titre).toBe("Deux")
  })
  it("rien si interrupteur coupé ou thème écarté", () => {
    expect(momentTip(toy, state({ enabled: false }), ["s1"])).toBeNull()
    expect(momentTip(toy, state({ dismissedThemes: ["beta"] }), ["s1"])).toBeNull()
  })
  it("supplément proposé seulement s'il n'existe pas déjà", () => {
    const d = { duration: "as_planned" as const, issues: ["hair"], note: null }
    expect(debriefFollowUp(d, detailingDebrief).suggestions.map((x) => x.kind)).toContain("surcharge")
    expect(debriefFollowUp(d, detailingDebrief, { surchargeListed: true }).suggestions).toEqual([])
    expect(debriefFollowUp(d, detailingDebrief, { tip: false }).tip).toBeNull()
    expect(surchargeExists(detailingTips, ["hair"], ["Supplément poils d'animaux", "Intérieur"])).toBe(true)
    expect(surchargeExists(detailingTips, ["hair"], ["Intérieur"])).toBe(false)
    expect(surchargeExists(detailingTips, ["hair", "sand"], ["Supplément poils"])).toBe(false)
    expect(surchargeExists(detailingTips, ["stains"], ["Supplément poils"])).toBe(false)
  })
  it("pack du métier : un souci poils mène à l'astuce poils", () => {
    expect(momentTip(detailingTips, state(), ["hair"])?.theme).toBe("poils")
  })
})

describe("L155 — recherche tolérante", () => {
  const sheet = "Moquettes diluées : brosse sur visseuse et injecteur-extracteur"
  it.each(["moquette", "nettoyage moquette", "moquete", "MOQUETTES", "extracteur injecteur"])("« %s » trouve la fiche", (q) => {
    expect(matchesQuery(`Nettoyage ${sheet}`, q)).toBe(true)
  })
  it("mot absent → aucun résultat ; mot court sans tolérance", () => {
    expect(matchesQuery(sheet, "carrosserie")).toBe(false)
    expect(matchesQuery(sheet, "moquette zzzz")).toBe(false)
    expect(matchesQuery("sol", "sal")).toBe(false)
  })
  it("la page trouve la moquette sur les vraies données", () => {
    const view = (q: string) => renderToStaticMarkup(createElement(PracticesView, { data: detailingPractices, theme: "", tenant: null, guide: getFlowGuide(), q, tips: { texts: detailingTips.texts, kept: [] } }))
    expect(view("moquete")).toMatch(/oquette/)
    expect(view("xylophone")).toContain(detailingTips.texts.noResult)
  })
})

describe("L155 — réponses et état", () => {
  it("« Utile » range l'astuce, « Pas pour moi » écarte le thème", () => {
    const t = toy.tips[0]
    const kept = applyAnswer(state(), t, "useful")
    expect(kept.kept).toEqual([tipId(t)])
    expect(kept.seen).toEqual([tipId(t)])
    const out = applyAnswer(state(), t, "not_for_me")
    expect(out.dismissedThemes).toEqual(["alpha"])
    expect(out.kept).toEqual([])
  })
  it("valeur inconnue refusée", () => {
    for (const bad of ["", "oui", null, 3, { a: 1 }, "USEFUL"]) expect(parseTipAnswer(bad)).toBeNull()
    expect(parseTipAnswer("useful")).toBe("useful")
  })
  it("la page affiche « Mes astuces gardées » avec le compteur", () => {
    const html = renderToStaticMarkup(
      createElement(PracticesView, { data: detailingPractices, theme: "", tenant: null, guide: getFlowGuide(), tips: { texts: detailingTips.texts, kept: [{ titre: "Mon astuce", texte: "Texte" }] } }),
    )
    expect(html).toContain("Mes astuces gardées")
    expect(html).toContain("1 gardée<")
    expect(html).not.toContain("1 gardées")
    expect(html).toContain("Mon astuce")
    // en bas de liste : après les fiches « Par prestation »
    expect(html.indexOf("Mes astuces gardées")).toBeGreaterThan(html.indexOf("Par prestation"))
  })
})

describe("L155 — corrections de revue (aperçu validé)", () => {
  it("page Bonnes pratiques : la liste par type, avec sous-titre, vient avant les conseils par thème", () => {
    const guide = getFlowGuide()
    const html = renderToStaticMarkup(
      createElement(PracticesView, { data: detailingPractices, theme: "", tenant: null, guide, tips: { texts: detailingTips.texts, kept: [] } }),
    )
    const iType = html.indexOf(detailingTips.texts.byType)
    expect(iType).toBeGreaterThan(-1)
    expect(iType).toBeLessThan(html.indexOf('aria-label="Thèmes"'))
    const first = guide.data!.types_de_nettoyage[0]
    expect(html).toContain(first.outils.slice(0, 3).join(", "))
  })
  it("supplément : libellé avec le souci, « Plus tard » à la place de « Non merci »", () => {
    const f = debriefFollowUp({ duration: "as_planned", issues: ["sand"], note: null }, detailingDebrief)
    expect(f.suggestions.find((s) => s.kind === "surcharge")?.label).toBe("Ajouter un supplément « sable »")
    expect(detailingTips.texts.later).toBe("Plus tard")
    expect(read("components/flow/debrief-card.tsx")).toMatch(/done\.later/)
  })
  it("le préfixe de l'astuce n'est ajouté qu'à une astuce de la mémoire (conseil L129 inchangé)", () => {
    expect(read("app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions.ts")).toMatch(/tipPrefix = ""[\s\S]*tipPrefix = tips\.texts\.prefix/)
  })
})

describe("L155 — isolation, droits, neutralité", () => {
  it("chaque lecture/écriture de l'état est filtrée par companyId", () => {
    const src = read("lib/flow/tips/store.ts")
    expect(src).toMatch(/from\(flowTipsState\)\.where\(eq\(flowTipsState\.companyId, companyId\)\)/)
    expect(src).toMatch(/\.values\(\{ companyId, \.\.\.values \}\)/)
    expect(src).toMatch(/flowDebriefs\.companyId, companyId/)
    expect(src).toMatch(/bookings\.companyId, companyId/)
    expect(src).toMatch(/services\.companyId, companyId/)
  })
  it("les actions : companyId de la session seulement, droits et rôles côté serveur", () => {
    const src = read("app/admin/(dashboard)/flow/tips-actions.ts")
    expect(src.match(/requireCompanyMember\(MANAGERS\)/g)).toHaveLength(2)
    expect(src).toContain('canUseFeature(tenant.id, "flow")')
    expect(src).not.toMatch(/companyId\s*[:,)]/)
    expect(src).toMatch(/export async function answerTipAction\(answer: unknown\)/)
    expect(src).toMatch(/export async function setTipsEnabledAction\(enabled: unknown\)/)
    expect(src).toContain("isSuperAdmin")
  })
  it("aucun envoi : ni SMS, ni e-mail, ni notification", () => {
    for (const f of readdirSync(join(process.cwd(), "lib/flow/tips")).map((x) => `lib/flow/tips/${x}`).concat(["app/admin/(dashboard)/flow/tips-actions.ts"])) {
      expect(read(f), f).not.toMatch(/sendSms|sendEmail|from "resend"|lib\/sms|lib\/notifications|lib\/email|webpush/i)
    }
  })
  it("le moteur est neutre : aucun mot de métier, d'IA ou d'emoji", () => {
    for (const f of readdirSync(join(process.cwd(), "lib/flow/tips")).map((x) => `lib/flow/tips/${x}`)) {
      expect(read(f), f).not.toMatch(/voiture|véhicule|vehicule|detailing|detailer|jantes|lavage|moquette|DetailFlow|claude|anthropic|openai/i)
      expect(read(f), f).not.toMatch(/\p{Extended_Pictographic}/u)
    }
    const shown = JSON.stringify(detailingTips.texts) + read("components/flow/tip-of-week.tsx") + read("components/flow/tips-setting.tsx")
    expect(shown).not.toMatch(/\p{Extended_Pictographic}|claude|anthropic|openai|\bIA\b/iu)
  })
  it("pack du métier : une astuce par thème écarté, textes en vouvoiement, aucun montant", () => {
    expect(getFlowTipsPack()).toBe(detailingTips)
    expect(detailingTips.tips.length).toBeGreaterThan(20)
    const t = detailingTips.texts
    expect(t.prefix).toBe("Ce que font beaucoup de detailers : ")
    expect(JSON.stringify(t)).not.toMatch(/€|\d+ ?euros/)
  })
  it("carte de la semaine : conforme à l'aperçu (ni préfixe « au bon moment », ni ligne fabricant)", () => {
    const src = read("components/flow/tip-of-week.tsx")
    expect(src).not.toMatch(/texts\.prefix|texts\.manufacturer/)
  })
  it("l'écran Aujourd'hui : droit flow, OWNER/ADMIN, jamais pour un super-admin", () => {
    const src = read("app/admin/(dashboard)/page.tsx")
    expect(src).toMatch(/!canFlow \|\| isSpirit \|\| isSuperAdmin \|\| \(role !== "OWNER" && role !== "ADMIN"\)/)
    expect(read("app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions.ts")).toMatch(/tips && !isSuperAdmin && role !== "EMPLOYEE"/)
  })
  it("menu Plus : « Bonnes pratiques » sous Flow, sans sous-titre ; masquée avec Flow", () => {
    const items = (o: Parameters<typeof buildPlusGroups>[0]) => buildPlusGroups(o).find((g) => g.id === "connaitre")!.items
    const on = items({ intent: null, customSiteKey: null })
    expect(on.map((i) => i.label).slice(0, 2)).toEqual(["Flow", "Bonnes pratiques"])
    expect(on[1]).toMatchObject({ href: "/admin/flow/bonnes-pratiques" })
    expect(on[1]).not.toHaveProperty("subtitle")
    expect(items({ intent: null, customSiteKey: null, flow: false }).map((i) => i.label)).not.toContain("Bonnes pratiques")
    expect(items({ intent: null, customSiteKey: "spirit-acs" }).map((i) => i.label)).not.toContain("Bonnes pratiques")
  })
  it("migration additive et idempotente", () => {
    const sql = read("scripts/flow-astuces-migration.sql")
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "flow_tips_state"')
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS")
    expect(sql.replace(/^--.*$/gm, "")).not.toMatch(/\b(DROP|RENAME|ALTER)\b/i)
  })
})
