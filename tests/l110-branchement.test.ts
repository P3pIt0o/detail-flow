import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { findCategoryByTab, getVisibleSettingsCategories } from "@/lib/admin/settings-nav"
import { searchSettings } from "@/lib/admin/settings-search"
import { getCoachLibrary } from "@/lib/coach/library"
import { buildCoachEmail, buildCoachPush } from "@/lib/coach/messages"

/** L110 — branchements : cron, réglages, accueil, bundle. */

const read = (p: string) => readFileSync(p, "utf8")

describe("L110 — branchements", () => {
  it("passe isolée dans /api/cron/notifications (aucun nouveau cron)", () => {
    const route = read("app/api/cron/notifications/route.ts")
    expect(route).toMatch(/try \{\s*coach = await runCoachPass\(now\)/)
    expect(route).toContain("coach_error")
    expect(read("vercel.json")).not.toContain("coach")
  })

  it("le conseil du jour passe APRÈS les notifications dues (rappels jamais retardés)", () => {
    const route = read("app/api/cron/notifications/route.ts")
    const due = route.indexOf("await processDueNotifications(now)")
    const coach = route.indexOf("await runCoachPass(now)")
    expect(due).toBeGreaterThan(0)
    expect(coach).toBeGreaterThan(due)
  })

  it("onglet « Mon coach » dans « Messages », trouvable par la recherche, absent pour Spirit", () => {
    expect(findCategoryByTab("conseils")).toMatchObject({ id: "communications", label: "Messages" })
    expect(findCategoryByTab("conseils", "spirit-acs")).toBeNull()
    const spirit = getVisibleSettingsCategories("spirit-acs").find((c) => c.id === "communications")
    expect(spirit?.subTabs.map((t) => t.value)).not.toContain("conseils")
    const found = searchSettings("coach", null)
    expect(found.some((r) => r.href.includes("tab=conseils"))).toBe(true)
    expect(searchSettings("coach", "spirit-acs").some((r) => r.href.includes("tab=conseils"))).toBe(false)
    const page = read("app/admin/(dashboard)/parametres/page.tsx")
    expect(page).toContain('id="reglage-conseils"')
    expect(page).toContain("coachSchemaReady()")
  })

  it("carte placée sous « À faire maintenant » ; accueil branché sans toucher à la ligne de contexte", () => {
    const screen = read("components/admin/today/today-screen.tsx")
    expect(screen.indexOf("{coachCard}")).toBeGreaterThan(screen.indexOf("<MainAction"))
    const home = read("app/admin/(dashboard)/page.tsx")
    expect(home).toContain("const { tenant: company, user, isSuperAdmin } = await requireCompanyMember()")
    expect(home).toContain("getCoachCard(")
  })

  it("carte : « Régler le coach » est à droite, comme l'aperçu", () => {
    expect(read("components/admin/today/coach-card.tsx")).toMatch(/view\.settingsHref\} className="[^"]*justify-end/)
  })

  it("parcours standard : aucun onglet visé par un conseil n'est masqué (donc jamais remplacé)", () => {
    for (const t of getCoachLibrary()) {
      const [path, query] = t.action.split("?tab=")
      if (path === "/admin/parametres") expect(findCategoryByTab(query), t.id).not.toBeNull()
    }
  })

  it("gestes : l'entreprise vient de requireCompanyMember, jamais du navigateur", () => {
    const actions = read("app/admin/(dashboard)/coach-actions.ts")
    expect(actions).toContain("await requireCompanyMember()")
    expect(actions).not.toMatch(/input\??\.(companyId|userId|tenant)/)
  })

  it("bibliothèque incluse dans les fonctions serveur (accueil et cron)", () => {
    const cfg = read("next.config.mjs")
    expect(cfg).toMatch(/"\/admin": \["\.\/content\/conseils\/\*\*"\]/)
    expect(cfg).toMatch(/"\/api\/cron\/notifications": \["\.\/content\/conseils\/\*\*"\]/)
  })

  it("e-mail : le bouton est l'action du conseil (libellé et lien) ; repli « Ouvrir DetailFlow »", () => {
    const tip = { title: "T", lines: ["L."] }
    const u = "https://detailflow.test/u"
    const a = buildCoachEmail(tip, { appUrl: "https://detailflow.test/admin/factures", unsubscribeUrl: u, actionLabel: "Voir mes factures" })
    expect(a.html).toContain('href="https://detailflow.test/admin/factures"')
    expect(a.html).toContain(">Voir mes factures</a>")
    expect(a.text).toContain("Voir mes factures : https://detailflow.test/admin/factures")
    expect(buildCoachEmail(tip, { appUrl: "https://detailflow.test/admin", unsubscribeUrl: u }).html).toContain(">Ouvrir DetailFlow</a>")
  })

  it("textes de notification et d'e-mail : échappés, signés, sans données de client", () => {
    const tip = { title: "Testez <b>ici</b>", lines: ["Ligne & une.", "Deux.", "Trois."] }
    const mail = buildCoachEmail(tip, { appUrl: "https://detailflow.test/admin", unsubscribeUrl: "https://detailflow.test/api/coach/unsubscribe?c=1&u=x&t=y" })
    expect(mail.html).toContain("Testez &lt;b&gt;ici&lt;/b&gt;")
    expect(mail.html).toContain("Ligne &amp; une.")
    expect(mail.html).toContain("Ne plus recevoir le conseil du jour")
    expect(mail.text).toContain("L'équipe DetailFlow")
    expect(buildCoachPush(tip, "2026-12-03")).toEqual({
      title: "Conseil du jour : Testez <b>ici</b>",
      body: "Ligne & une.",
      url: "/admin",
      tag: "coach-2026-12-03",
    })
  })
})
