import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  FLOW_BLOCKERS,
  FLOW_STAGES,
  defaultChannels,
  defaultPermissions,
  defaultProfile,
  isActionSnoozed,
  normalizeStoredProfile,
  parseFlowAnswers,
  rememberAction,
  type FlowProfile,
} from "@/lib/flow/types"
import { buildWeekPlan, findEmptyDay, shortName, FLOW_PLAN_MAX, FLOW_PLAN_MIN, type FlowContext } from "@/lib/flow/plan"
import {
  buildSupportMessage,
  formatInternationalPhone,
  markHelpShown,
  parseHelpLog,
  registerFieldError,
  registerVisit,
  screenKeyFromPath,
  shouldOfferHelp,
  supportLinks,
} from "@/lib/flow/help"
import { getFlowPack } from "@/lib/flow/packs"
import { FLOW_ACTION_KEYS, FLOW_SCREEN_KEYS } from "@/lib/flow/pack"
import { getSupportContacts, siteConfig } from "@/config/site"
import { LEAD_KIND_LABELS, LEAD_SOURCE_LABELS, isLeadKind, isLeadSource } from "@/lib/leads/model"
import { PLAN_MATRIX, planFeature } from "@/lib/licensing/registry"
import { LICENSE_PLANS } from "@/lib/licensing/types"

const NOW = new Date("2026-11-29T10:00:00Z")
const pack = getFlowPack()

const ctx = (over: Partial<FlowContext> = {}): FlowContext => ({
  businessName: "Éclat Auto",
  city: "Lyon",
  openDayCount: 5,
  serviceCount: 3,
  recentClients: ["Marc D.", "Sophie L.", "Karim B."],
  hasPastClients: true,
  emptyDay: { date: "2026-12-01", label: "Mardi" },
  unpaidCount: 0,
  paymentsReady: true,
  ...over,
})

const profile = (over: Partial<FlowProfile> = {}): FlowProfile => ({ ...defaultProfile(), answeredAt: NOW.toISOString(), ...over })

describe("L125 — questionnaire et autorisations", () => {
  it("valeurs par défaut : je démarre, trouver des clients, canaux du profil, propositions + prospection", () => {
    const p = defaultProfile()
    expect(p.stage).toBe("starting")
    expect(p.blockers).toEqual(["find_clients"])
    expect(p.channels).toEqual(defaultChannels("starting"))
    expect(p.answeredAt).toBeNull()
    expect(p.helpEnabled).toBe(true)
    expect(defaultPermissions()).toEqual({
      suggestions: true,
      followups: false,
      prospecting: true,
      reviews: false,
      prospect_emails: false,
      social: false,
    })
  })

  it("canaux pré-cochés selon le profil", () => {
    expect(defaultChannels("starting")).toEqual(["google", "word_of_mouth", "partners"])
    expect(defaultChannels("regular")).toEqual(["google", "word_of_mouth", "instagram"])
    expect(defaultChannels("growing")).toEqual(["partners", "companies", "linkedin"])
  })

  it("réponses valides enregistrées ; propositions toujours actives", () => {
    const r = parseFlowAnswers({
      stage: "growing",
      blockers: ["admin", "pricing", "pricing"],
      channels: ["linkedin"],
      permissions: { suggestions: false, followups: true },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.stage).toBe("growing")
    expect(r.value.blockers).toEqual(["pricing", "admin"])
    expect(r.value.permissions.suggestions).toBe(true)
    expect(r.value.permissions.followups).toBe(true)
    expect(r.value.permissions.prospecting).toBe(false)
  })

  it("valeurs inconnues refusées côté serveur", () => {
    const base = { stage: "starting", blockers: [], channels: [], permissions: {} }
    expect(parseFlowAnswers({ ...base, stage: "boss" }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, blockers: ["hack"] }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, channels: "google" }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, permissions: { admin: true } }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, permissions: { followups: "oui" } }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, permissions: null }).ok).toBe(false)
  })

  it("« bientôt » (e-mails, réseaux sociaux) jamais activables", () => {
    const base = { stage: "starting", blockers: [], channels: [] }
    expect(parseFlowAnswers({ ...base, permissions: { prospect_emails: true } }).ok).toBe(false)
    expect(parseFlowAnswers({ ...base, permissions: { social: true } }).ok).toBe(false)
    const stored = normalizeStoredProfile({ permissions: { social: true, prospect_emails: true, suggestions: false } })
    expect(stored.permissions.social).toBe(false)
    expect(stored.permissions.prospect_emails).toBe(false)
    expect(stored.permissions.suggestions).toBe(true)
  })

  it("ligne stockée relue sans erreur, valeurs inconnues ignorées (modifiable)", () => {
    const p = normalizeStoredProfile({
      stage: "regular",
      blockers: ["reviews", "zzz"],
      channels: ["instagram"],
      helpEnabled: false,
      answeredAt: new Date("2026-11-20T00:00:00Z"),
      actions: { review_requests: { state: "dismissed", at: "2026-11-20T00:00:00Z" }, bad: { state: "x", at: "y" } },
    })
    expect(p.stage).toBe("regular")
    expect(p.blockers).toEqual(["reviews"])
    expect(p.helpEnabled).toBe(false)
    expect(p.answeredAt).toBe("2026-11-20T00:00:00.000Z")
    expect(Object.keys(p.actions)).toEqual(["review_requests"])
  })
})

describe("L125 — plan de la semaine", () => {
  it("3 à 5 actions pour chaque profil et chaque frein", () => {
    for (const stage of FLOW_STAGES) {
      for (const blocker of FLOW_BLOCKERS) {
        for (const c of [ctx(), ctx({ recentClients: [], hasPastClients: false, emptyDay: null })]) {
          const plan = buildWeekPlan(profile({ stage, blockers: [blocker], channels: defaultChannels(stage) }), c, pack, NOW)
          expect(plan.length, `${stage}/${blocker}`).toBeGreaterThanOrEqual(FLOW_PLAN_MIN)
          expect(plan.length, `${stage}/${blocker}`).toBeLessThanOrEqual(FLOW_PLAN_MAX)
          expect(new Set(plan.map((a) => a.key)).size).toBe(plan.length)
        }
      }
    }
  })

  it("chaque frein fait remonter son action", () => {
    const top = (blocker: (typeof FLOW_BLOCKERS)[number]) =>
      buildWeekPlan(profile({ blockers: [blocker], channels: [] }), ctx(), pack, NOW).map((a) => a.key)
    expect(top("pricing")).toContain("pricing_check")
    expect(top("no_shows")).toContain("no_show_deposit")
    expect(top("phone_time")).toContain("quick_replies")
    expect(top("reviews")[0]).toBe("review_requests")
    expect(top("admin")).toContain("invoices_followup")
    expect(top("find_clients")).toContain("partners_outreach")
  })

  it("horaires ou prestation manquants passent en premier", () => {
    const plan = buildWeekPlan(profile(), ctx({ openDayCount: 0, serviceCount: 0 }), pack, NOW)
    expect(plan.slice(0, 2).map((a) => a.key)).toEqual(["setup_hours", "setup_service"])
  })

  it("« pas pour moi » absente avant 14 jours, revient après", () => {
    const base = profile({ blockers: ["reviews"] })
    expect(buildWeekPlan(base, ctx(), pack, NOW)[0].key).toBe("review_requests")
    const dismissed = { ...base, actions: rememberAction({}, "review_requests", "dismissed", NOW) }
    const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000)
    expect(buildWeekPlan(dismissed, ctx(), pack, at(13)).map((a) => a.key)).not.toContain("review_requests")
    expect(buildWeekPlan(dismissed, ctx(), pack, at(14)).map((a) => a.key)).toContain("review_requests")
  })

  it("délais de pause (fiche) : « faite » 7 jours, « plus tard » 1 jour, « pas pour moi » 14 jours", () => {
    const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000)
    const cases = [
      ["done", 7],
      ["later", 1],
      ["dismissed", 14],
    ] as const
    for (const [state, days] of cases) {
      const mem = rememberAction({}, "share_work", state, NOW)
      expect(isActionSnoozed(mem, "share_work", new Date(at(days).getTime() - 1000)), state).toBe(true)
      expect(isActionSnoozed(mem, "share_work", at(days)), state).toBe(false)
      const p = profile({ channels: ["instagram"], actions: mem })
      expect(buildWeekPlan(p, ctx(), pack, new Date(at(days).getTime() - 1000)).map((a) => a.key), state).not.toContain("share_work")
      expect(buildWeekPlan(p, ctx(), pack, at(days)).map((a) => a.key), state).toContain("share_work")
    }
    // Cas cités par la fiche : « faite » absente à 6 jours, « pas pour moi » absente à 13.
    expect(isActionSnoozed(rememberAction({}, "share_work", "done", NOW), "share_work", at(6))).toBe(true)
    expect(isActionSnoozed(rememberAction({}, "share_work", "dismissed", NOW), "share_work", at(13))).toBe(true)
    expect(isActionSnoozed(rememberAction({}, "share_work", "later", NOW), "share_work", at(0.5))).toBe(true)
  })

  it("plusieurs actions en pause : moins de 3 actions, sans action de remplissage", () => {
    const paused = ["partners_outreach", "share_work", "word_of_mouth"] as const
    let actions = {}
    for (const k of paused) actions = rememberAction(actions, k, "later", NOW)
    const keys = buildWeekPlan(
      profile({ blockers: ["find_clients"], channels: [], actions }),
      ctx({ recentClients: [], hasPastClients: false, emptyDay: null }),
      pack,
      NOW,
    ).map((a) => a.key)
    // Seule action restante du classement : « quick_replies » (score de base). Aucun complément.
    expect(keys).toEqual(["quick_replies"])
    for (const k of paused) expect(keys).not.toContain(k)
  })

  it("deux actions disponibles : le plan en montre deux", () => {
    let actions = {}
    for (const k of ["partners_outreach", "share_work"] as const) actions = rememberAction(actions, k, "dismissed", NOW)
    const keys = buildWeekPlan(
      profile({ blockers: ["find_clients"], channels: [], actions }),
      ctx({ recentClients: [], hasPastClients: false, emptyDay: null }),
      pack,
      NOW,
    ).map((a) => a.key)
    expect(keys).toEqual(["word_of_mouth", "quick_replies"])
  })

  it("tout en pause : liste vide, aucune action en pause réaffichée", () => {
    let actions = {}
    for (const k of FLOW_ACTION_KEYS) actions = rememberAction(actions, k, "dismissed", NOW)
    const p = profile({ blockers: ["find_clients"], channels: [], actions })
    expect(buildWeekPlan(p, ctx(), pack, NOW)).toEqual([])
  })

  it("liste vide : message « Vous êtes à jour »", () => {
    const src = readFileSync(join(process.cwd(), "components/flow/flow-plan.tsx"), "utf8")
    expect(src).toContain("Vous êtes à jour. Les actions mises de côté reviendront plus tard.")
  })

  it("message prêt seulement si le domaine est autorisé ; la proposition reste affichée", () => {
    const off = buildWeekPlan(profile({ blockers: ["reviews"] }), ctx(), pack, NOW)[0]
    expect(off.key).toBe("review_requests")
    expect(off.allowed).toBe(false)
    expect(off.message).toBeNull()
    const perms = { ...defaultPermissions(), reviews: true }
    const on = buildWeekPlan(profile({ blockers: ["reviews"], permissions: perms }), ctx(), pack, NOW)[0]
    expect(on.allowed).toBe(true)
    expect(on.message).toContain("Éclat Auto")
  })

  it("prospection autorisée par défaut : recherche sur la carte + message à copier", () => {
    const a = buildWeekPlan(profile(), ctx(), pack, NOW).find((x) => x.key === "partners_outreach")!
    expect(a.allowed).toBe(true)
    expect(a.mapsUrl).toBe(`https://www.google.com/maps/search/${encodeURIComponent("garage près de Lyon")}`)
    expect(a.message).toContain("Éclat Auto")
  })

  it("pas de relance sans ancien client, pas de demande d'avis sans client récent", () => {
    const keys = buildWeekPlan(
      profile({ stage: "regular", blockers: ["find_clients", "reviews"] }),
      ctx({ recentClients: [], hasPastClients: false }),
      pack,
      NOW,
    ).map((a) => a.key)
    expect(keys).not.toContain("empty_day")
    expect(keys).not.toContain("review_requests")
  })

  it("jour vide : premier jour ouvert sans rendez-vous dans les 7 jours", () => {
    // 2026-11-29 = dimanche. Ouverts lundi→vendredi ; lundi 30 déjà pris.
    expect(findEmptyDay("2026-11-29", [1, 2, 3, 4, 5], ["2026-11-30"])).toEqual({ date: "2026-12-01", label: "Mardi" })
    expect(findEmptyDay("2026-11-29", [], [])).toBeNull()
    expect(shortName("Marc  Dupont")).toBe("Marc D.")
    expect(shortName("Karim")).toBe("Karim")
  })
})

describe("L125 — aide spontanée", () => {
  const base = { enabled: true, typing: false, log: {}, today: "2026-11-29" }

  it("les 4 signaux déclenchent la bulle", () => {
    expect(shouldOfferHelp({ ...base, signal: "idle", screen: "hours" })).toBe(true)
    expect(shouldOfferHelp({ ...base, signal: "field_error", screen: "services" })).toBe(true)
    expect(shouldOfferHelp({ ...base, signal: "back_forth", screen: "clients" })).toBe(true)
    expect(shouldOfferHelp({ ...base, signal: "empty_search", screen: "clients" })).toBe(true)
  })

  it("inactivité : seulement sur un écran de réglage", () => {
    expect(shouldOfferHelp({ ...base, signal: "idle", screen: "today" })).toBe(false)
    expect(shouldOfferHelp({ ...base, signal: "idle", screen: "settings" })).toBe(true)
  })

  it("une fois par écran et par jour", () => {
    const log = markHelpShown({}, "hours", "2026-11-29")
    expect(shouldOfferHelp({ ...base, log, signal: "idle", screen: "hours" })).toBe(false)
    expect(shouldOfferHelp({ ...base, log, signal: "empty_search", screen: "clients" })).toBe(true)
    expect(shouldOfferHelp({ ...base, log, today: "2026-11-30", signal: "idle", screen: "hours" })).toBe(true)
    expect(parseHelpLog(JSON.stringify(log))).toEqual(log)
    expect(parseHelpLog("{pas du json")).toEqual({})
  })

  it("jamais pendant une saisie, et désactivable", () => {
    expect(shouldOfferHelp({ ...base, typing: true, signal: "field_error", screen: "hours" })).toBe(false)
    expect(shouldOfferHelp({ ...base, enabled: false, signal: "field_error", screen: "hours" })).toBe(false)
  })

  it("même champ en erreur 2 fois ; va-et-vient A/B/A/B en moins d'une minute", () => {
    let r = registerFieldError({}, "price")
    expect(r.triggered).toBe(false)
    r = registerFieldError(r.counts, "name")
    expect(r.triggered).toBe(false)
    expect(registerFieldError(r.counts, "price").triggered).toBe(true)

    let h = registerVisit([], { screen: "hours", at: 0 })
    h = registerVisit(h.history, { screen: "settings", at: 10_000 })
    h = registerVisit(h.history, { screen: "hours", at: 20_000 })
    expect(registerVisit(h.history, { screen: "settings", at: 30_000 }).triggered).toBe(true)
    expect(registerVisit(h.history, { screen: "settings", at: 90_000 }).triggered).toBe(false)
  })

  it("chemin → écran", () => {
    expect(screenKeyFromPath("/admin")).toBe("today")
    expect(screenKeyFromPath("/admin/parametres", "hours")).toBe("hours")
    expect(screenKeyFromPath("/admin/parametres")).toBe("settings")
    expect(screenKeyFromPath("/admin/clients/12")).toBe("clients")
    expect(screenKeyFromPath("/admin/inconnu")).toBe("other")
  })

  it("message d'assistance : écran, essai, entreprise — aucune donnée sensible", () => {
    const msg = buildSupportMessage({ screenTitle: "Horaires", tried: "l'aide de Flow", companyName: "Éclat\nAuto" })
    expect(msg).toBe("Bonjour, j'ai besoin d'aide sur l'écran Horaires. J'ai essayé : l'aide de Flow. Entreprise : Éclat Auto.")
    expect(msg).not.toMatch(/@|\d{6,}/)
  })

  it("boutons masqués si coordonnée vide ; WhatsApp au format international", () => {
    expect(supportLinks({ email: "", whatsapp: "" }, "x", "Aide")).toEqual({ whatsappUrl: null, emailUrl: null })
    const l = supportLinks({ email: "support@detailflow.fr", whatsapp: "33674213285" }, "Bonjour", "Aide")
    expect(l.whatsappUrl).toBe("https://wa.me/33674213285?text=Bonjour")
    expect(l.emailUrl).toBe("mailto:support@detailflow.fr?subject=Aide&body=Bonjour")
    expect(formatInternationalPhone("33674213285")).toBe("+33 6 74 21 32 85")
  })

  it("coordonnées : module de marque, surchargeables par variables d'env", () => {
    expect(siteConfig.support).toEqual({ email: "support@detailflow.fr", whatsapp: "33674213285" })
    expect(getSupportContacts({})).toEqual({ email: "support@detailflow.fr", whatsapp: "33674213285" })
    expect(getSupportContacts({ SUPPORT_EMAIL: "aide@x.fr", SUPPORT_WHATSAPP: "" })).toEqual({ email: "aide@x.fr", whatsapp: "" })
  })
})

describe("L125 — pack métier et réutilisation", () => {
  it("le pack couvre toutes les actions et tous les écrans", () => {
    for (const k of FLOW_ACTION_KEYS) expect(pack.actions[k], k).toBeDefined()
    for (const s of FLOW_SCREEN_KEYS) {
      expect(pack.help[s].faq.length, s).toBe(3)
      expect(pack.help[s].intro.length, s).toBeLessThan(140)
    }
    expect(pack.firstService.durationMin).toBeGreaterThan(0)
  })

  it("revue : sans Stripe Connect / paiements désactivés, Flow ne propose jamais l'acompte", () => {
    const p = profile({ blockers: ["no_shows"] })
    expect(buildWeekPlan(p, ctx(), pack, NOW).map((a) => a.key)).toContain("no_show_deposit")
    const off = buildWeekPlan(p, ctx({ paymentsReady: false }), pack, NOW)
    expect(off.map((a) => a.key)).not.toContain("no_show_deposit")
    expect(off.length).toBeGreaterThanOrEqual(FLOW_PLAN_MIN)
    // Même en complément (actions toujours applicables mises en pause).
    let snoozed = p
    for (const k of FLOW_ACTION_KEYS) if (k !== "no_show_deposit") snoozed = { ...snoozed, actions: rememberAction(snoozed.actions, k, "dismissed", NOW) }
    expect(buildWeekPlan(snoozed, ctx({ paymentsReady: false }), pack, NOW).map((a) => a.key)).not.toContain("no_show_deposit")
  })

  it("revue : paymentsReady exige Stripe Connect actif ET paiements activés (lecture tenant)", () => {
    const src = readFileSync(join(process.cwd(), "lib/flow/query.ts"), "utf8")
    expect(src).toMatch(/c\."paymentsEnabled" and c\."stripeChargesEnabled" and c\."stripeAccountId" is not null\s+from companies c where c\.id = \$\{cid\}/)
  })

  it("revue : aucune aide ne décrit le badge « Pro » (kind reporté à L126)", () => {
    for (const s of FLOW_SCREEN_KEYS) {
      for (const { q, a } of pack.help[s].faq) {
        expect(`${q} ${a}`.includes("« Pro »"), s).toBe(false)
      }
    }
  })

  it("revue : le délai de relance cité dans l'aide suit RELAUNCH_AFTER_DAYS", () => {
    const src = readFileSync(join(process.cwd(), "lib/admin/today.ts"), "utf8")
    const days = Number(/RELAUNCH_AFTER_DAYS = (\d+)/.exec(src)?.[1])
    const relaunch = pack.help.today.faq.find((f) => f.q.includes("relance"))
    expect(relaunch?.a).toContain(`${days} jours`)
  })

  it("écran 3 : libellé exact « Bouche-à-oreille et recommandations » (décision du 29/11)", () => {
    expect(pack.channels.word_of_mouth).toBe("Bouche-à-oreille et recommandations")
  })

  it("le pack ne promet ni parrainage ni cartes cadeaux (libellés compris)", () => {
    const dir = join(process.cwd(), "lib/flow/packs/detailing")
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8").toLowerCase()
      expect(src.includes("parrain"), f).toBe(false)
      expect(/cartes? cadeaux?/.test(src), f).toBe(false)
    }
  })

  it("aucune action ne promet une fonction absente (parrainage) ; chaque lien ouvre un écran existant", () => {
    const c = ctx()
    const words = { ...c, emptyDayLabel: c.emptyDay?.label ?? null }
    for (const k of FLOW_ACTION_KEYS) {
      const a = pack.actions[k]
      const text = `${a.title(words)} ${a.why(words)} ${a.cta}`.toLowerCase()
      expect(text.includes("parrain"), k).toBe(false)
    }
    const plans = FLOW_STAGES.flatMap((stage) =>
      FLOW_BLOCKERS.map((b) =>
        buildWeekPlan(profile({ stage, blockers: [b] }), ctx({ openDayCount: 0, serviceCount: 0 }), pack, NOW),
      ),
    ).flat()
    const settings = readFileSync(join(process.cwd(), "app/admin/(dashboard)/parametres/page.tsx"), "utf8")
    for (const href of new Set(plans.map((a) => a.href).filter((h): h is string => !!h))) {
      const [path, query] = href.split("?")
      const page = join(process.cwd(), "app/admin/(dashboard)", path.replace(/^\/admin/, ""), "page.tsx")
      expect(statSync(page, { throwIfNoEntry: false })?.isFile(), href).toBe(true)
      const tab = new URLSearchParams(query ?? "").get("tab")
      if (tab) expect(settings.includes(`TabsContent value="${tab}"`), href).toBe(true)
    }
  })

  it("« Partager mon lien » ouvre l'écran qui copie le lien ; aucune promesse chiffrée sur l'acompte", () => {
    const quick = buildWeekPlan(profile({ blockers: ["phone_time"] }), ctx(), pack, NOW).find(
      (a) => a.key === "quick_replies",
    )
    expect(quick?.href).toBe("/admin/ma-reservation")
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/ma-reservation/page.tsx"), "utf8")
    expect(page).toContain("LinkActions")
    const c = ctx()
    expect(pack.actions.no_show_deposit.why({ ...c, emptyDayLabel: null }).toLowerCase()).not.toContain("fortement")
  })

  it("les actions serveur Flow refusent aussi les sites où Flow est masqué (showFlow)", () => {
    const src = readFileSync(join(process.cwd(), "app/admin/(dashboard)/flow/actions.ts"), "utf8")
    const body = src.slice(src.indexOf("async function flowTenant"), src.indexOf("function refresh"))
    expect(body).toContain("showFlow(")
    expect(body).toContain('canUseFeature(tenant.id, "flow")')
  })

  it("aucun mot métier ni nom de marque dans lib/flow hors packs/", () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f)
        if (statSync(p).isDirectory()) {
          if (f !== "packs") walk(p)
        } else if (f !== "pack.ts") files.push(p) // pack.ts = sélecteur du pack actif (importe packs/<métier>) : seul endroit autorisé
      }
    }
    walk(join(process.cwd(), "lib/flow"))
    walk(join(process.cwd(), "components/flow"))
    expect(files.length).toBeGreaterThan(3)
    for (const f of files) {
      const src = readFileSync(f, "utf8").toLowerCase()
      for (const word of ["detailflow", "detailing", "voiture", "véhicule", "vehicule", "jante", "garage", "lavage", "toilett"]) {
        expect(src.includes(word), `${f} contient « ${word} »`).toBe(false)
      }
    }
  })
})

describe("L125 — migration leads.kind : déploiement sûr", () => {
  const sql = readFileSync(join(process.cwd(), "scripts/flow-profiles-migration.sql"), "utf8")

  it("colonne additive, rejouable, avec défaut pour les prospects existants", () => {
    expect(sql).toMatch(/ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'particulier';/)
    const code = sql.replace(/^\s*--.*$/gm, "")
    expect(code).not.toMatch(/\b(DROP|RENAME)\b/i)
  })

  it("l'en-tête ne prétend plus que le CRM lit leads.kind (déclaration reportée à L126)", () => {
    const head = sql.split("CREATE TABLE")[0]
    expect(head).not.toMatch(/le CRM lit/i)
    expect(head).not.toContain("column kind does not exist")
    expect(head).toContain("L126")
  })

  it("aucune action ne promet une réduction réservée aux clients fidèles (page Offres)", () => {
    const c = ctx()
    const words = { ...c, emptyDayLabel: c.emptyDay?.label ?? null }
    for (const k of FLOW_ACTION_KEYS) {
      const a = pack.actions[k]
      expect(`${a.title(words)} ${a.why(words)}`.toLowerCase(), k).not.toMatch(/réduction[^.]*fidèles/)
    }
    expect(pack.actions.word_of_mouth.title(words)).toBe("Créez une offre pour vos clients")
    expect(pack.actions.word_of_mouth.cta).toBe("Préparer") // L136 : libellés courts
  })

  it("l'en-tête impose l'ordre : Preview, sauvegarde Neon, prod, puis fusion", () => {
    const head = sql.split("CREATE TABLE")[0]
    expect(head).toContain("ORDRE DE DÉPLOIEMENT")
    const steps = ["Preview", "sauvegarde Neon", "prod", "fusionner"].map((w) => head.indexOf(w, head.indexOf("ORDRE")))
    for (const i of steps) expect(i).toBeGreaterThan(0)
    expect([...steps].sort((a, b) => a - b)).toEqual(steps)
  })

  it("l'aide ne promet pas une photo dans la fiche prestation (écran inexistant)", () => {
    const src = readFileSync(join(process.cwd(), "lib/flow/packs/detailing/index.ts"), "utf8")
    expect(src).not.toContain("depuis la fiche de la prestation")
  })

  it("le schéma Drizzle ne lit pas encore leads.kind (le CRM ne tombe pas si la fusion précède la migration)", async () => {
    const { getTableColumns } = await import("drizzle-orm")
    const { leads } = await import("@/lib/db/schema")
    expect(Object.keys(getTableColumns(leads))).not.toContain("kind")
  })

  it("« prospects existants = particulier » reste testé en SQL brut, sans Drizzle ; déclaration reportée à L126", () => {
    const dbTest = readFileSync(join(process.cwd(), "tests/l125-flow-db.test.ts"), "utf8")
    expect(dbTest).toContain("particulier")
    expect(dbTest).not.toMatch(/leads\.kind/)
    const schema = readFileSync(join(process.cwd(), "lib/db/schema.ts"), "utf8")
    expect(schema).toMatch(/déclarée ici par L126/)
  })
})

describe("L125 — droit flow et prospects pro", () => {
  it("droit `flow` ouvert à tous les plans", () => {
    for (const plan of LICENSE_PLANS) expect(planFeature(plan, "flow"), plan).toBe(true)
    expect(PLAN_MATRIX.FREE.features.flow).toBe(true)
  })

  it("source FLOW et type pro : libellés français", () => {
    expect(isLeadSource("FLOW")).toBe(true)
    expect(LEAD_SOURCE_LABELS.FLOW).toBe("Flow")
    expect(isLeadKind("particulier")).toBe(true)
    expect(isLeadKind("pro")).toBe(true)
    expect(isLeadKind("entreprise")).toBe(false)
    expect(LEAD_KIND_LABELS).toEqual({ particulier: "Particulier", pro: "Pro" })
  })
})
