import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const getAvailability = vi.fn()
vi.mock("@/lib/booking/availability", () => ({
  getAvailability: (...args: unknown[]) => getAvailability(...args),
  createAvailabilityContext: () => ({}),
}))

import { loadNextSlot, nextSlotLabel, pickSlotDuration, NEXT_SLOT_DAYS } from "@/lib/booking-link/next-slot"
import { splitDescription } from "@/lib/booking-link/includes"
import { formatHoursLines, linkDirectionsHref, linkExclusions, linkPracticalInfo, linkWriteHref } from "@/lib/booking-link/view"

describe("L157 prochain créneau", () => {
  // Accolades obligatoires : une fonction renvoyée serait exécutée comme nettoyage.
  beforeEach(() => {
    getAvailability.mockReset()
  })

  it("durée : prestation conseillée, sinon la plus courte", () => {
    expect(pickSlotDuration([{ popular: false, durationMin: 60 }, { popular: true, durationMin: 180 }])).toBe(180)
    expect(pickSlotDuration([{ popular: false, durationMin: 90 }, { popular: false, durationMin: 60 }])).toBe(60)
    expect(pickSlotDuration([])).toBe(0)
  })
  it("libellés", () => {
    expect(nextSlotLabel("2026-12-08", "14:00", "2026-12-08")).toBe("aujourd'hui 14 h")
    expect(nextSlotLabel("2026-12-09", "09:30", "2026-12-08")).toBe("demain 9 h 30")
    expect(nextSlotLabel("2026-12-18", "09:00", "2026-12-08")).toContain("vendredi 18")
  })
  it("s'arrête au premier créneau et passe l'entreprise au moteur", async () => {
    getAvailability.mockResolvedValueOnce({ slots: [] }).mockResolvedValueOnce({ slots: ["09:00"] })
    expect(await loadNextSlot(11, "Europe/Paris", 60)).toBe("demain 9 h")
    expect(getAvailability).toHaveBeenCalledTimes(2)
    expect(getAvailability.mock.calls.every((c) => c[4] === 11)).toBe(true)
  })
  it("aucun créneau sous 14 jours : masqué ; le cache ne se partage pas entre entreprises", async () => {
    getAvailability.mockResolvedValue({ slots: [] })
    expect(await loadNextSlot(12, null, 60)).toBeNull()
    expect(getAvailability).toHaveBeenCalledTimes(NEXT_SLOT_DAYS)
    await loadNextSlot(13, null, 60)
    expect(getAvailability).toHaveBeenCalledTimes(NEXT_SLOT_DAYS * 2)
  })
  it("erreur du moteur : masqué", async () => {
    getAvailability.mockImplementation(async () => {
      throw new Error("base")
    })
    expect(await loadNextSlot(14, null, 60)).toBeNull()
  })
})

describe("L157 description affichée telle que saisie", () => {
  it("liste à coches ou puces saisies par le detailer : une ligne par élément", () => {
    expect(splitDescription("✓ Jantes\n✓ Cire")).toEqual({ includes: ["Jantes", "Cire"], exclusions: [] })
    expect(splitDescription("✓ Jantes ✓ Cire")).toEqual({ includes: ["Jantes", "Cire"], exclusions: [] })
    expect(splitDescription("- Jantes\n• Cire\n* Vitres\n– Coffre\n-Tapis").includes).toEqual([
      "Jantes",
      "Cire",
      "Vitres",
      "Coffre",
      "Tapis",
    ])
  })
  it("aucune détection de mots : option, supplément, exclu, non compris restent du texte simple", () => {
    for (const text of [
      "Nos options pour aller plus loin :\n✓ Céramique\nJantes",
      "Options pour aller plus loin\n- Céramique",
      "Exclusions :\n- moteur\ntexte",
      "Poils d'animaux : 20 €",
      "Lavage complet. Moteur non compris.",
      "En option : Suppléments, sauf moteur, sur devis +20 €",
    ]) {
      const { includes, exclusions } = splitDescription(text)
      // Telle que saisie : les retours à la ligne sont conservés.
      expect(includes, text).toEqual([text])
      expect(exclusions, text).toEqual([])
    }
  })
  it("croix : jamais cochée, texte simple", () => {
    expect(splitDescription("✓ Jantes\n❌ Moteur").includes).toEqual(["✓ Jantes\n❌ Moteur"])
  })
  it("texte simple : espaces en trop réduits, lignes gardées", () => {
    expect(splitDescription("Intérieur   :\r\n  - sièges\r\n  - tapis  ").includes).toEqual(["Intérieur :\n- sièges\n- tapis"])
  })
  it("vide : aucun élément", () => {
    expect(splitDescription(null)).toEqual({ includes: [], exclusions: [] })
    expect(splitDescription("  \n ")).toEqual({ includes: [], exclusions: [] })
  })
})

describe("L157 mentions, contact et infos pratiques", () => {
  it("WhatsApp : mobiles de France, Suisse et Belgique", () => {
    const wa = (phone: string, country?: string) => linkWriteHref(phone, null, country)
    expect(wa("+41 79 123 45 67")).toBe("https://wa.me/41791234567")
    expect(wa("0041791234567")).toBe("https://wa.me/41791234567")
    expect(wa("079 123 45 67", "CH")).toBe("https://wa.me/41791234567")
    expect(wa("+32 492 10 68 26")).toBe("https://wa.me/32492106826")
    expect(wa("0492 10 68 26", "BE")).toBe("https://wa.me/32492106826")
    expect(wa("06 12 34 56 78", "FR")).toBe("https://wa.me/33612345678")
    // Fixes et autres pays : pas de WhatsApp.
    for (const [phone, country] of [["+41 22 123 45 67"], ["02 123 45 67", "BE"], ["04 91 23 45 67", "FR"], ["+352 621 123 456"]]) {
      expect(wa(phone, country), phone).toBeNull()
    }
  })
  it("Itinéraire et Écrire : seulement avec une donnée valable", () => {
    expect(linkDirectionsHref(null)).toBeNull()
    expect(linkDirectionsHref("1 rue A, 7000 Mons")).toContain("destination=1%20rue")
    expect(linkWriteHref("0612345678", "a@b.fr")).toBe("https://wa.me/33612345678")
    expect(linkWriteHref(null, "a@b.fr")).toBe("mailto:a@b.fr")
    expect(linkWriteHref(null, "a@b.fr?bcc=c@d.fr")).toBeNull()
    expect(linkWriteHref(null, null)).toBeNull()
  })
  it("horaires regroupés ; zone et paiement seulement s'ils sont réglés", () => {
    const open = (day: number) => ({ day, open: true, from: "09:00", to: "18:00" })
    expect(formatHoursLines([open(1), open(2), { day: 3, open: false, from: null, to: null }, open(4)])).toEqual([
      "Lun – Mar, 9 h – 18 h",
      "Jeu, 9 h – 18 h",
    ])
    const base = { mobile: true, city: "Pottes", maxDistanceKm: null, hours: [], paymentPlan: "on_site" as const, depositMethods: "transfer" }
    expect(linkPracticalInfo(base)).toEqual([])
    expect(linkPracticalInfo({ ...base, maxDistanceKm: 30, paymentPlan: "offline_deposit", depositMethods: "transfer,wero,stripe" })).toEqual([
      { label: "Zone", lines: ["Jusqu'à 30 km autour de Pottes"] },
      { label: "Acompte", lines: ["Virement bancaire (IBAN), Wero"] },
    ])
  })
})
