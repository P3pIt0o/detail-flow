import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { CONSEILS_DIR, loadLibraryFrom, parseTip } from "@/lib/coach/library"
import { ALL_SETTINGS_TABS } from "@/lib/admin/settings-nav"
import { COACH_SEASONS, COACH_THEMES } from "@/lib/coach/types"

/**
 * L110 — la bibliothèque de conseils (`content/conseils/*.md`) : au moins 120
 * conseils valides, et les règles de contenu de la fiche (vouvoiement, aucune
 * marque imposée, aucun chiffre inventé, aucune promesse, sécurité, aucune IA).
 */

const lib = loadLibraryFrom(CONSEILS_DIR)
const tips = lib.tips
const text = (t: (typeof tips)[number]) => [t.title, ...t.lines].join("\n")

describe("L110 — bibliothèque", () => {
  it("au moins 120 conseils, tous valides, identifiants uniques", () => {
    expect(lib.errors).toEqual([])
    expect(readdirSync(CONSEILS_DIR).filter((f) => f.endsWith(".md")).length).toBe(tips.length)
    expect(tips.length).toBeGreaterThanOrEqual(120)
    expect(new Set(tips.map((t) => t.id)).size).toBe(tips.length)
  })

  it("chaque thème est fourni ; technique et produits suffisent pour un employé", () => {
    for (const theme of COACH_THEMES) expect(tips.filter((t) => t.theme === theme).length, theme).toBeGreaterThanOrEqual(15)
    expect(tips.filter((t) => t.theme === "technique" || t.theme === "produits").length).toBeGreaterThanOrEqual(40)
    expect(tips.filter((t) => t.level === "confirme").length).toBeGreaterThanOrEqual(8)
  })

  it("chaque signal et chaque saison a des conseils", () => {
    expect(tips.filter((t) => t.signal === "impayes" && t.theme === "argent").length).toBeGreaterThanOrEqual(4)
    expect(tips.filter((t) => t.signal === "agenda_vide").length).toBeGreaterThanOrEqual(5)
    expect(tips.filter((t) => t.signal === "peu_avis" && t.theme === "clients").length).toBeGreaterThanOrEqual(4)
    for (const s of COACH_SEASONS) expect(tips.filter((t) => t.season === s).length, s).toBeGreaterThanOrEqual(3)
  })

  it("les actions pointent vers des pages /admin existantes (onglets de réglages connus)", () => {
    for (const t of tips) {
      const [path, query] = t.action.split("?")
      const dir = join(process.cwd(), "app/admin/(dashboard)", path.replace(/^\/admin\/?/, ""))
      expect(existsSync(join(dir, "page.tsx")), `${t.id} → ${t.action}`).toBe(true)
      if (query) expect(ALL_SETTINGS_TABS, t.id).toContain(query.replace(/^tab=/, ""))
    }
  })

  it("le bouton sert le conseil : le lien de réservation mène à son écran, rien vers les réductions", () => {
    expect(tips.find((t) => t.id === "clients-partenariat-garage")?.action).toBe("/admin/ma-reservation")
    expect(tips.filter((t) => t.action === "/admin/offres").map((t) => t.id)).toEqual([])
  })

  it("aucune mention d'IA, aucune promesse, vouvoiement", () => {
    for (const t of tips) {
      const s = text(t)
      expect(s, t.id).not.toMatch(/\bIA\b|intelligence artificielle|chatgpt|\bclaude\b|robot|algorithme/i)
      expect(s, t.id).not.toMatch(/garanti|à coup sûr|doublez|triplez|assuré de|sans effort/i)
      // « ton » est aussi un nom (« un ton calme ») : on vise les pronoms et possessifs sans ambiguïté.
      expect(s, t.id).not.toMatch(/(^|[\s'’(])(tu|ta|tes|toi)(?=[\s.,!?;:)]|$)/im)
    }
  })

  it("aucun chiffre inventé : prix marqué « exemple », aucun pourcentage", () => {
    for (const t of tips) {
      for (const line of [t.title, ...t.lines]) {
        if (/€|\beuros?\b/i.test(line)) expect(line, t.id).toMatch(/exemple/i)
        expect(line, t.id).not.toMatch(/%|pour ?cent/i)
      }
    }
  })

  it("les conseils « produits » rappellent une règle de sécurité", () => {
    for (const t of tips.filter((x) => x.theme === "produits")) {
      expect(text(t), t.id).toMatch(/gants|aér|zone cachée|zone peu visible|fiche de données de sécurité|étiquet/i)
    }
  })

  it("source « jantes » reformulée : précautions présentes, aucune personne citée", () => {
    const all = tips.map(text).join("\n")
    expect(all).toMatch(/jante[^\n]*froide|refroidi/i)
    expect(all).toMatch(/bouchons de valve/i)
    expect(all).toMatch(/pH neutre/i)
    expect(all).not.toMatch(/groupe de detailers|whatsapp|\+33|\b0[67]\d{8}\b/i)
  })

  it("le format invalide est refusé (en-tête, lignes, action, prix)", () => {
    const ok = `---\nid: test-ok\ntheme: technique\nniveau: tous\nlieu: tous\naction: /admin/prestations\naction_label: Voir\n---\n# Titre\nUn.\nDeux.\nTrois.\n`
    expect(parseTip(ok).ok).toBe(true)
    expect(parseTip(ok.replace("theme: technique", "theme: autre")).ok).toBe(false)
    expect(parseTip(ok.replace("Trois.\n", "")).ok).toBe(false)
    expect(parseTip(ok.replace("/admin/prestations", "https://exemple.fr")).ok).toBe(false)
    expect(parseTip(ok.replace("/admin/prestations", "/admin/../x")).ok).toBe(false)
    expect(parseTip("# sans en-tête").ok).toBe(false)
  })
})
