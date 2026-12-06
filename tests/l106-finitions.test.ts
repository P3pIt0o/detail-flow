import { describe, expect, it, vi } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { buildPlusGroups, plusHint, PLUS_SUPPORT } from "@/lib/admin/nav"
import { confirmHandlers } from "@/components/ui/confirm-dialog"
import { nextNetworkState } from "@/lib/admin/network-status"
import manifest from "@/app/manifest"
import { ERREUR_TITRE, texteErreur } from "@/components/error-screen"

/** L106 — finitions reprises de GroomFlow (page Plus, confirmations, erreurs, réseau, icône, 14 px). */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const GROOMING = /animal|animaux|toilett|pelage|chien|chat\b/i

describe("L106 — page « Plus »", () => {
  const tenants = [
    { intent: null, customSiteKey: null },
    { intent: "public_page" as const, customSiteKey: null },
    { intent: "booking_only" as const, customSiteKey: null },
    { intent: null, customSiteKey: "cleanyzer" },
    { intent: null, customSiteKey: "spirit-acs" },
  ]

  it("une phrase d'aide sous chaque entrée, en vocabulaire detailing", () => {
    for (const t of tenants) {
      for (const item of buildPlusGroups(t).flatMap((g) => g.items)) {
        const hint = plusHint(item)
        // Décision de Clément (L127) : « Flow » reste sans sous-titre.
        if (item.href === "/admin/flow") {
          expect(hint).toBe("")
          continue
        }
        expect(hint, item.href).toBeTruthy()
        expect(hint).not.toMatch(GROOMING)
      }
    }
  })

  it("« Une question ? Nous écrire » ouvre la messagerie vers le support", () => {
    expect(PLUS_SUPPORT).toEqual({
      label: "Une question ? Nous écrire",
      hint: "Ouvre votre messagerie",
      href: "mailto:support@detailflow.fr",
    })
    const page = read("app/admin/(dashboard)/plus/page.tsx")
    expect(page).toContain("PLUS_SUPPORT")
    expect(page).toContain("plusHint(")
  })

  it("« Copier mon lien » reste en bas de Plus et disparaît pour un site sur mesure", () => {
    const shell = read("components/admin/admin-shell.tsx")
    const block = shell.slice(shell.indexOf("const mobileAccount"), shell.indexOf("return (", shell.indexOf("const mobileAccount")))
    expect(block).toMatch(/hideShareActions \? null : widgetAction \?/)
    expect(block).toContain("<CopyLinkButton")
    // Rendu après le contenu de la page : tout en bas.
    expect(shell.indexOf("{mobileAccount}")).toBeGreaterThan(shell.indexOf("{children}"))
  })
})

describe("L106 — confirmations", () => {
  it("annuler ne déclenche rien ; une double touche ne confirme qu'une fois", () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    const fired = { current: false }
    const h = confirmHandlers(onConfirm, onOpenChange, fired)
    h.cancel()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    h.confirm()
    h.confirm()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  const FILES = [
    "components/admin/booking-status-actions.tsx",
    "components/admin/booking-delete-button.tsx",
    "components/admin/services-manager.tsx",
    "components/admin/options-manager.tsx",
    "components/admin/vehicle-types-manager.tsx",
    "components/admin/invoice-editor.tsx",
    "components/admin/product-purchases-table.tsx",
    "components/admin/calendar-sync-panel.tsx",
    "components/admin/settings/review-settings.tsx",
    "components/admin/settings/gallery-settings.tsx",
    "components/admin/settings/photo-gallery-settings.tsx",
    "components/admin/settings/promo-settings.tsx",
    "components/admin/settings/timeoff-settings.tsx",
    "components/admin/settings/spirit-service-photos.tsx",
    "components/admin/settings/spirit-site-texts.tsx",
    "components/admin/settings/appearance-settings.tsx",
    "components/admin/customer-subscriptions/plan-wizard.tsx",
    "components/admin/customer-subscriptions/plan-configurator.tsx",
    "components/admin/offres/offers-manager.tsx",
    "components/admin/leads/lead-follow-up-controls.tsx",
    "components/public-page/hero-image-field.tsx",
    "components/flow/memory-view.tsx",
    "components/admin/visit/visit-flow.tsx",
    "components/flow/social/social-dashboard.tsx",
    "components/flow/social/new-post-wizard.tsx",
  ]

  it("nouvelle publication : « Annuler la publication » attend la réponse", () => {
    expect(read("components/flow/social/new-post-wizard.tsx")).toMatch(/if \(!\(await ask\([\s\S]{0,200}?cancelSocialPostAction/)
  })

  it("publication programmée : annulée seulement après un « oui »", () => {
    const src = read("components/flow/social/social-dashboard.tsx")
    expect(src).toMatch(/const ok = await ask\([\s\S]{0,250}?if \(ok\) run\(\(\) => cancelSocialPostAction\(p\.id\)\)/)
    // Aucun autre appel qui contournerait le dialogue.
    expect(src.match(/cancelSocialPostAction\(/g)).toHaveLength(1)
  })

  it("règle de Flow et photo de visite : rien n'est supprimé avant la réponse", () => {
    expect(read("components/flow/memory-view.tsx")).toMatch(/if \(!\(await ask\([\s\S]{0,200}?removeRuleAction/)
    expect(read("components/admin/visit/visit-flow.tsx")).toMatch(/if \(!\(await ask\([\s\S]{0,200}?deleteVisitPhotoAction/)
  })

  it("chaque suppression, annulation ou réinitialisation passe par le même dialogue", () => {
    for (const f of FILES) {
      const src = read(f)
      expect(src, f).toContain("useConfirm")
      expect(src, f).not.toMatch(/(?<![\w.])(window\.)?confirm\(/)
    }
  })

  it("annuler un rendez-vous : texte de la maquette", () => {
    const src = read("components/admin/booking-status-actions.tsx")
    expect(src).toContain("Annuler ce rendez-vous ?")
    expect(src).toContain("Oui, annuler le rendez-vous")
    // Un client sans e-mail n'est pas prévenu : le dialogue ne doit pas le promettre.
    expect(src).toContain("S'il a indiqué une adresse e-mail, le client sera prévenu. Sinon, prévenez-le vous-même.")
  })
})

describe("L106 — erreurs, chargement, réseau", () => {
  it("pages d'erreur en français, sans message technique", () => {
    expect(ERREUR_TITRE).toBe("Un souci est survenu")
    expect(texteErreur("Aujourd'hui")).toContain("revenez à Aujourd'hui")
    for (const f of ["app/error.tsx", "app/global-error.tsx", "app/admin/(dashboard)/error.tsx"]) {
      const src = read(f)
      expect(src, f).toMatch(/Réessayer|ErrorScreen/)
      expect(src, f).not.toContain("error.message")
      expect(src).not.toMatch(GROOMING)
    }
    expect(read("app/global-error.tsx")).toContain('lang="fr"')
    expect(read("app/admin/(dashboard)/loading.tsx")).toContain("Chargement en cours")
  })

  it("bandeau réseau : visible hors ligne seulement, texte de la maquette", () => {
    expect(nextNetworkState("offline")).toBe("offline")
    expect(nextNetworkState("online")).toBe("online")
    const banner = read("components/admin/network-banner.tsx")
    expect(banner).toMatch(/>\s*Pas de réseau\. Vos changements ne sont pas enregistrés\.\s*</)
    expect(banner).not.toContain("De retour en ligne")
    expect(read("components/admin/admin-shell.tsx")).toContain("<NetworkBanner />")
  })
})

describe("L106 — raccourcis de l'icône", () => {
  it("Aujourd'hui, Agenda, Nouveau client ; pages existantes", () => {
    const m = manifest()
    expect(m.shortcuts?.map((s) => [s.name, s.url])).toEqual([
      ["Aujourd'hui", "/admin"],
      ["Agenda", "/admin/calendrier"],
      ["Nouveau client", "/admin/clients/new"],
    ])
    expect(existsSync(join(process.cwd(), "app/admin/(dashboard)/clients/new"))).toBe(true)
    expect(m.name).toBe("DetailFlow")
  })
})

describe("L106 — textes de 14 px minimum dans l'admin", () => {
  const walk = (dir: string): string[] =>
    readdirSync(join(process.cwd(), dir)).flatMap((n) => {
      const p = `${dir}/${n}`
      return statSync(join(process.cwd(), p)).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : []
    })

  it("aucun texte de 10 ou 11 px", () => {
    const files = [...walk("components/admin"), ...walk("app/admin"), ...walk("components/flow"), "components/public-page/hero-image-field.tsx"]
    const bad = files.filter((f) => /text-\[1[01]px\]/.test(read(f)))
    expect(bad).toEqual([])
  })
})
