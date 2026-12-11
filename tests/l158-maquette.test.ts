import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { motion } from "framer-motion"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/app/admin/(dashboard)/abonnement/actions", () => ({ startSaasCheckoutAction: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/launch-offer-actions", () => ({ dismissLaunchOfferAction: vi.fn() }))

import {
  LaunchOfferBack,
  LaunchOfferFooter,
  LaunchOfferIncluded,
  LaunchOfferPlans,
  LaunchOfferPrice,
  LaunchOfferScreens,
  isLaunchDialogHidden,
} from "@/components/admin/launch-offer-dialog"
import { buildLaunchOfferView } from "@/lib/billing/launch-offer"
import { ALL_IN_MONTHLY_PRICE_CENTS, ALL_IN_YEARLY_PRICE_CENTS } from "@/lib/pricing/plans"

const offer = buildLaunchOfferView({
  monthlyCents: ALL_IN_MONTHLY_PRICE_CENTS,
  yearlyCents: ALL_IN_YEARLY_PRICE_CENTS,
  yearlyAvailable: true,
})

describe("L158 — animations d'ouverture", () => {
  it("le premier écran part de son état initial (animation jouée)", () => {
    const child = createElement(motion.div, { key: "hook", initial: { opacity: 0 }, animate: { opacity: 1 } })
    const out = renderToStaticMarkup(createElement(LaunchOfferScreens, null, child))
    expect(out).toContain("opacity:0")
  })
})

describe("L158 — conformité à la maquette", () => {
  it("ancien prix et remise empilés à droite, vert sombre translucide", () => {
    const out = renderToStaticMarkup(createElement(LaunchOfferPrice, { offer, reduce: true }))
    expect(out).toContain("ml-auto flex flex-col items-end")
    expect(out).toContain("bg-[#7CF0B5]/10")
    expect(out).not.toContain("emerald")
  })

  it("cartes : « Avant le 31 janvier » sans année, « Pour les nouvelles inscriptions »", () => {
    const out = renderToStaticMarkup(
      createElement(LaunchOfferPlans, { offer, interval: "month", onIntervalChange: () => {}, reduce: true }),
    )
    expect(out).toContain("Avant le 31 janvier</p>")
    expect(out).toContain("Pour les nouvelles inscriptions</p>")
  })

  it("« Retour » est écrit en toutes lettres", () => {
    const out = renderToStaticMarkup(createElement(LaunchOfferBack, { onBack: () => {} }))
    expect(out).toContain("Retour</button>")
  })

  it("liste « Tout est inclus » encadrée, une icône par ligne", () => {
    const out = renderToStaticMarkup(
      createElement(LaunchOfferIncluded, { highlights: offer.highlights, reduce: true }),
    )
    expect(out).toContain("rounded-2xl border")
    expect(out.match(/<svg/g)).toHaveLength(offer.highlights.length)
  })

  it("date limite en ambre avec une horloge", () => {
    const out = renderToStaticMarkup(
      createElement(LaunchOfferFooter, {
        offer,
        interval: "month",
        isOwner: true,
        pending: false,
        error: null,
        onSubscribe: () => {},
      }),
    )
    expect(out).toContain("text-[#F5C451]")
    expect(out).toContain("lucide-clock")
  })
})

describe("L158 — largeur sur ordinateur", () => {
  // La fenêtre est rendue dans un portail : on lit la source, faute de rendu statique possible.
  it("362 px au maximum, comme l'aperçu validé", () => {
    const source = readFileSync("components/admin/launch-offer-dialog.tsx", "utf8")
    expect(source).toContain("max-w-[362px]")
    expect(source).not.toContain("max-w-md")
  })
})

describe("L158 — fenêtre masquée", () => {
  it("à la fin du lancement, même dans un onglet resté ouvert", () => {
    expect(isLaunchDialogHidden("/admin", offer.endsAtMs - 1, offer.endsAtMs)).toBe(false)
    expect(isLaunchDialogHidden("/admin", offer.endsAtMs, offer.endsAtMs)).toBe(true)
  })
  it("sur le retour de paiement", () => {
    expect(isLaunchDialogHidden("/admin/abonnement/retour", 0, offer.endsAtMs)).toBe(true)
  })
})
