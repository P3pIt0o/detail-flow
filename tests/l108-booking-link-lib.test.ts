import { describe, expect, it } from "vitest"
import {
  DEFAULT_BOOKING_LINK_SETTINGS,
  arrangeLinkServices,
  bookingLinkImagePrefix,
  isServiceOnLink,
  parseBookingLinkSettings,
  readBookingLinkSettings,
  withBookingLinkSettings,
} from "@/lib/booking-link/settings"
import {
  TUNNEL_STEP_LABELS,
  checkoutReturnPath,
  tunnelDraftScope,
  tunnelHref,
  tunnelPayPath,
  tunnelRetryStep,
  tunnelStepHint,
  tunnelStepValid,
} from "@/lib/booking-link/tunnel"
import {
  bookingLinkPath,
  bookingLinkRequestSlug,
  bookingLinkUrl,
  parseBookingLinkPath,
} from "@/lib/tenant-shared"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { buildEmbedIframeSnippet, embedIframeSrc } from "@/lib/embed/snippet"
import { readFileSync } from "node:fs"

describe("L108 réglages du lien (siteContent.bookingLink)", () => {
  it("valeurs par défaut : rien à remplir pour démarrer", () => {
    expect(readBookingLinkSettings(null, 1)).toEqual(DEFAULT_BOOKING_LINK_SETTINGS)
    expect(readBookingLinkSettings({ autre: 1 }, 1)).toEqual(DEFAULT_BOOKING_LINK_SETTINGS)
    expect(DEFAULT_BOOKING_LINK_SETTINGS.showPhone).toBe(true)
    expect(DEFAULT_BOOKING_LINK_SETTINGS.showSocials).toBe(true)
  })

  it("nettoie les valeurs reçues (couleur, textes, listes)", () => {
    const s = parseBookingLinkSettings(
      {
        primaryColor: "red;background:url(x)",
        headerText: "x".repeat(1000),
        confirmationText: "  Merci !  ",
        showPhone: "oui",
        showSocials: false,
        serviceOrder: [3, "4", -1, 3, 1.5, 7],
        popularServiceIds: [7, 7],
        hiddenServiceIds: [9],
      },
      1,
    )
    expect(s.primaryColor).toBeNull()
    expect(s.headerText.length).toBe(280)
    expect(s.confirmationText).toBe("Merci !")
    expect(s.showPhone).toBe(true)
    expect(s.showSocials).toBe(false)
    expect(s.serviceOrder).toEqual([3, 7])
    expect(s.popularServiceIds).toEqual([7])
    expect(s.hiddenServiceIds).toEqual([9])
    expect(parseBookingLinkSettings({ primaryColor: "#1D4ED8" }, 1).primaryColor).toBe("#1D4ED8")
  })

  it("une image n'est acceptée que sous le préfixe du tenant (B ne pointe jamais vers A)", () => {
    const own = `${bookingLinkImagePrefix(2)}banner-1.jpg`
    const other = `${bookingLinkImagePrefix(1)}banner-1.jpg`
    expect(parseBookingLinkSettings({ bannerUrl: own }, 2).bannerUrl).toBe(own)
    expect(parseBookingLinkSettings({ bannerUrl: other }, 2).bannerUrl).toBeNull()
    expect(parseBookingLinkSettings({ logoUrl: "https://evil.example/x.png" }, 2).logoUrl).toBeNull()
    expect(parseBookingLinkSettings({ logoUrl: `${bookingLinkImagePrefix(2)}../x` }, 2).logoUrl).toBeNull()
    expect(bookingLinkImagePrefix(12).startsWith(bookingLinkImagePrefix(1))).toBe(false)
  })

  it("enregistre sans écraser le reste du contenu du site", () => {
    const merged = withBookingLinkSettings({ heroTitle: "Bonjour" }, { ...DEFAULT_BOOKING_LINK_SETTINGS, headerText: "Texte" })
    expect(merged.heroTitle).toBe("Bonjour")
    expect((merged.bookingLink as { headerText: string }).headerText).toBe("Texte")
  })

  it("ordre, masquage et étiquette Populaire propres au lien", () => {
    const services = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
    const s = { ...DEFAULT_BOOKING_LINK_SETTINGS, serviceOrder: [3, 1], hiddenServiceIds: [2], popularServiceIds: [1] }
    const out = arrangeLinkServices(services, s)
    expect(out.map((x) => x.id)).toEqual([3, 1, 4])
    expect(out.find((x) => x.id === 1)?.popular).toBe(true)
    expect(out.find((x) => x.id === 3)?.popular).toBe(false)
    expect(isServiceOnLink(2, s)).toBe(false)
    expect(isServiceOnLink(4, s)).toBe(true)
  })
})

describe("L108 route /r/<slug> (analyse pure, sans base)", () => {
  it("analyse le chemin", () => {
    expect(parseBookingLinkPath("/r/garage-demo")).toEqual({ slug: "garage-demo" })
    expect(parseBookingLinkPath("/r/garage-demo/paiement/12")).toEqual({ slug: "garage-demo" })
    expect(parseBookingLinkPath("/r")).toBeNull()
    expect(parseBookingLinkPath("/r/")).toBeNull()
    expect(parseBookingLinkPath("/r/ADMIN espace")).toBeNull()
    expect(parseBookingLinkPath("/reservation")).toBeNull()
    expect(parseBookingLinkPath("/rx/garage")).toBeNull()
  })

  it("sur le domaine d'un detailer, le tenant vient de l'hôte (un autre slug → 404 côté page)", () => {
    expect(bookingLinkRequestSlug("autre", { kind: "tenant", slug: "garage-demo" })).toBe("garage-demo")
    expect(bookingLinkRequestSlug("garage-demo", { kind: "root" })).toBe("garage-demo")
    expect(bookingLinkRequestSlug("garage-demo", { kind: "preview", slug: "autre" })).toBe("garage-demo")
  })

  it("URL partagée par l'admin : /r/<slug>", () => {
    expect(bookingLinkPath("garage-demo")).toBe("/r/garage-demo")
    expect(bookingLinkUrl("garage-demo", "detailflow.fr")).toBe("https://www.detailflow.fr/r/garage-demo")
    expect(humanReservationUrl("garage-demo", "detailflow.fr")).toBe("https://www.detailflow.fr/r/garage-demo")
    expect(humanReservationUrl("garage-demo", "detailflow.fr")).not.toContain("?tenant=")
  })

  it("le widget pointe vers le tunnel /r/<slug>?embed=1 (snippet et embed.js)", () => {
    expect(embedIframeSrc("garage-demo", "detailflow.fr")).toBe("https://www.detailflow.fr/r/garage-demo?embed=1")
    expect(buildEmbedIframeSnippet("garage-demo", "detailflow.fr")).toContain("/r/garage-demo?embed=1")
    const loader = readFileSync("public/embed.js", "utf8")
    expect(loader).toContain('"/r/" + encodeURIComponent(slug) + "?embed=1"')
    expect(loader).not.toContain("/reservation?embed=1")
  })

  it("le middleware pose le tenant de /r avant la réécriture marketing", () => {
    const src = readFileSync("middleware.ts", "utf8")
    const i = src.indexOf("parseBookingLinkPath(path)")
    expect(i).toBeGreaterThan(0)
    expect(i).toBeLessThan(src.indexOf("PROTECTION ANTI-FUITE MARKETING"))
    expect(src).toContain("bookingLinkRequestSlug(")
  })
})

describe("L108 parcours tunnel en 3 étapes", () => {
  it("3 étapes dans l'ordre", () => {
    expect(TUNNEL_STEP_LABELS).toEqual(["Véhicule", "Coordonnées", "Date et heure"])
  })

  it("validation : véhicule → coordonnées + lieu → créneau + prix serveur", () => {
    const base = { vehiclesComplete: true, contactValid: true, locationReady: true, hasSlot: true, canConfirm: true }
    expect(tunnelStepValid(base)).toEqual([true, true, true, true])
    expect(tunnelStepValid({ ...base, vehiclesComplete: false })[1]).toBe(false)
    expect(tunnelStepValid({ ...base, locationReady: false })[2]).toBe(false)
    expect(tunnelStepValid({ ...base, contactValid: false })[2]).toBe(false)
    expect(tunnelStepValid({ ...base, hasSlot: false })[3]).toBe(false)
    expect(tunnelStepValid({ ...base, canConfirm: false })[3]).toBe(false)
  })

  it("messages d'aide par étape", () => {
    const h = tunnelStepHint({ contactValid: false, locationType: null, locationReady: false, hasSlot: false, pricingIssue: false })
    expect(h[2]).toBe("Complétez vos coordonnées.")
    expect(h[3]).toBe("Choisissez un créneau.")
    const h2 = tunnelStepHint({ contactValid: true, locationType: null, locationReady: false, hasSlot: true, pricingIssue: true })
    expect(h2[2]).toBe("Choisissez où réaliser la prestation.")
    expect(h2[3]).toBe("Le prix n'a pas pu être vérifié.")
  })

  it("après un refus serveur, retour à la bonne étape", () => {
    expect(tunnelRetryStep("slot_taken")).toBe(3)
    expect(tunnelRetryStep("out_of_range")).toBe(2)
    expect(tunnelRetryStep("autre")).toBeNull()
  })

  it("brouillon séparé par slug sur /r", () => {
    expect(tunnelDraftScope("a")).not.toBe(tunnelDraftScope("b"))
    expect(tunnelDraftScope("a")).not.toBe("a")
  })

  it("liens internes au tunnel uniquement", () => {
    expect(tunnelHref("garage-demo")).toBe("/r/garage-demo")
    expect(tunnelHref("garage-demo", { serviceId: 4 })).toBe("/r/garage-demo?service=4")
    expect(tunnelHref("garage-demo", { serviceId: 4, embed: true })).toBe("/r/garage-demo?service=4&embed=1")
    expect(tunnelHref("garage-demo", { embed: true })).toBe("/r/garage-demo?embed=1")
  })

  it("paiement : reste sous /r/<slug>/paiement", () => {
    expect(tunnelPayPath("garage-demo", "/reservation/paiement/42", "DF-1")).toBe("/r/garage-demo/paiement/42?ref=DF-1")
    expect(tunnelPayPath("garage-demo", "/reservation/paiement/42", "A&B")).toBe("/r/garage-demo/paiement/42?ref=A%26B")
    expect(tunnelPayPath("garage-demo", "https://evil.example/paiement/42", "x")).toBeNull()
    expect(tunnelPayPath("garage-demo", "/reservation/paiement/abc", "x")).toBeNull()
  })

  it("retour Stripe non détournable : URL construite côté serveur depuis le slug du tenant", () => {
    const tunnel = checkoutReturnPath("tunnel", "garage-demo", 42)
    expect(tunnel).toBe("/r/garage-demo/paiement/42/retour?session_id={CHECKOUT_SESSION_ID}")
    const standard = checkoutReturnPath(undefined, "garage-demo", 42)
    expect(standard).toBe("/reservation/paiement/42/retour?session_id={CHECKOUT_SESSION_ID}&tenant=garage-demo")
    expect(checkoutReturnPath("https://evil.example", "garage-demo", 42)).toBe(standard)
    expect(checkoutReturnPath("/r/autre", "garage-demo", 42)).toBe(standard)
  })

  it("startBookingCheckout n'accepte que le drapeau, jamais une URL", () => {
    const src = readFileSync("app/(site)/reservation/paiement/checkout-actions.ts", "utf8")
    expect(src).toContain("checkoutReturnPath(returnTo, tenant.slug, bookingId)")
  })
})
