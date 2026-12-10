import { describe, expect, it } from "vitest"
import { formatPhoneDisplay, splitIncludes, summarizeIncludes } from "@/lib/booking-link/includes"
import { linkPlaceChips } from "@/lib/booking-link/view"
import {
  cardPublicUrl,
  publicPageUrl,
  companyCounters,
  contactHref,
  filterCompanies,
  isCreatedToday,
  attentionMessage,
  type FilterableCompany,
} from "@/lib/super-admin/company-filters"
import { resolveTenantPublicPresentation } from "@/lib/super-admin/public-presentation"

describe("L157 découpage des inclus", () => {
  it("découpe sur ✓, « + » en début de ligne et retours à la ligne", () => {
    expect(splitIncludes("✓ Aspiration ✓ Plastiques  nettoyés\n+ Vitres\n+ Parfum")).toEqual([
      "Aspiration",
      "Plastiques nettoyés",
      "Vitres",
      "Parfum",
    ])
  })
  it("vide, espaces seuls et séparateurs seuls : aucun élément", () => {
    expect(splitIncludes(null)).toEqual([])
    expect(splitIncludes("   \n  ")).toEqual([])
    expect(splitIncludes("✓ ✓ +")).toEqual([])
  })
  it("sans séparateur : une seule ligne ; un « + » au milieu d'une phrase est conservé", () => {
    expect(splitIncludes("Aspiration et plastiques.")).toEqual(["Aspiration et plastiques."])
    expect(splitIncludes("Lavage + cire")).toEqual(["Lavage + cire"])
  })
  it("« + N autres » : rien de replié à 3 éléments ou moins", () => {
    expect(summarizeIncludes(["a", "b", "c"])).toEqual({ visible: ["a", "b", "c"], hidden: [] })
    expect(summarizeIncludes(["a", "b", "c", "d", "e"])).toEqual({ visible: ["a", "b", "c"], hidden: ["d", "e"] })
  })
})

describe("L157 numéro lisible", () => {
  it("met en forme BE et FR, sinon garde l'affichage d'origine", () => {
    expect(formatPhoneDisplay("+32492106826", "0492 10 68 26")).toBe("+32 492 10 68 26")
    expect(formatPhoneDisplay("+33612345678", "06 12 34 56 78")).toBe("+33 6 12 34 56 78")
    expect(formatPhoneDisplay("+14155550100", "+1 415 555 0100")).toBe("+1 415 555 0100")
    expect(formatPhoneDisplay(null, "06 00")).toBe("06 00")
  })
  it("numéro belge à 8 chiffres", () => {
    expect(formatPhoneDisplay("+3269123456", "069 12 34 56")).toBe("+32 69 12 34 56")
  })
  it("pastilles de lieu", () => {
    expect(linkPlaceChips({ mobile: true, workshop: true })).toEqual(["Se déplace", "En atelier"])
    expect(linkPlaceChips({ mobile: false, workshop: true })).toEqual(["En atelier"])
    expect(linkPlaceChips({ mobile: false, workshop: false })).toEqual([])
  })
})

const NOW = Date.parse("2026-12-07T12:00:00Z")
const day = (n: number) => new Date(NOW - n * 24 * 3600 * 1000)
const base: FilterableCompany = {
  name: "Éclat Auto",
  slug: "eclat",
  ownerEmail: "pro@example.test",
  createdAt: day(30),
  bookingCount: 5,
  billingMode: "free",
  subscriptionStatus: null,
}
// Champs de licence présents pour prouver qu'ils ne décident plus de rien.
const licensed = (name: string, extra: Record<string, unknown>) => ({ ...base, name, slug: name.toLowerCase(), ...extra })
const list: FilterableCompany[] = [
  base,
  { ...base, name: "Neuve", slug: "neuve", createdAt: day(1), bookingCount: 0 },
  licensed("Abonnee", { billingMode: "subscription", subscriptionStatus: "active" }),
  licensed("Essai", { billingMode: "subscription", subscriptionStatus: "trialing" }),
  licensed("Fondateur", { licensePlan: "FOUNDER", licenseGeneration: "LIFETIME_V1" }),
  licensed("Offerte", { licensePlan: "PRO", status: "BETA" }),
  licensed("Vie", { billingMode: "lifetime" }),
]

describe("L157 filtres super-admin", () => {
  const names = (f: Parameters<typeof filterCompanies>[1], q = "") => filterCompanies(list, f, q, NOW).map((c) => c.name)
  it("Toutes, Nouvelles, Sans réservation, Payantes, Lifetime", () => {
    expect(names("all")).toHaveLength(7)
    expect(names("new")).toEqual(["Neuve"])
    expect(names("no-booking")).toEqual(["Neuve"])
    expect(names("paid")).toEqual(["Abonnee", "Vie"])
    expect(names("lifetime")).toEqual(["Vie"])
  })
  it("recherche sans accent ni casse, combinée au filtre", () => {
    expect(names("all", "eclat")).toEqual(["Éclat Auto"])
    expect(names("all", "PRO@EXAMPLE")).toHaveLength(7)
    expect(names("paid", "vie")).toEqual(["Vie"])
    expect(names("new", "vie")).toEqual([])
  })
  it("3 chiffres réels", () => {
    expect(companyCounters(list, NOW)).toEqual({ total: 7, recent: 1, withoutBooking: 1 })
  })
  it("alertes : prestations absentes, sinon 0 réservation à 2 jours", () => {
    const alert = (age: number, bookingCount: number, serviceCount: number) =>
      attentionMessage({ createdAt: day(age), bookingCount, serviceCount }, NOW)
    expect(alert(0, 0, 0)).toBe("Prestations pas encore renseignées. Lui proposer de le faire à sa place ?")
    expect(alert(1, 0, 3)).toBeNull()
    expect(alert(2, 0, 3)).toBe("Aucune réservation 2 jours après la création. Lui proposer son aide ?")
    expect(alert(10, 1, 3)).toBeNull()
    expect(isCreatedToday({ createdAt: day(0.5) }, NOW)).toBe(true)
  })
  it("adresse e-mail piégée : aucun lien", () => {
    for (const email of ["a@b.fr?bcc=x@y.fr", "a@b.fr&cc=x", "a%0A@b.fr", "a@b.fr#x"]) {
      expect(contactHref(email, "x"), email).toBeNull()
    }
  })
  it("« Envoyer un message » : mailto seulement avec un e-mail valide", () => {
    expect(contactHref("pro@example.test", "Éclat")).toMatch(/^mailto:pro@example\.test\?subject=/)
    expect(contactHref(null, "x")).toBeNull()
    expect(contactHref(null, "x", "+32 492 10 68 26")).toBe("tel:+32492106826")
    expect(contactHref(null, "x", "pas un numéro")).toBeNull()
    // « Nouveau aujourd'hui » : date civile de Paris, pas 24 h glissantes.
    expect(isCreatedToday({ createdAt: "2026-12-07T22:30:00Z" }, Date.parse("2026-12-08T10:00:00Z"))).toBe(false)
    expect(contactHref("a b@c", "x")).toBeNull()
  })
  it("un seul lien de réservation : le lien court remplace /reservation?tenant=", () => {
    const p = resolveTenantPublicPresentation({ slug: "eclat", onboardingIntent: "booking_only", customSiteKey: null, rootDomain: "detailflow.fr" })
    expect(p.publicUrl).toContain("?tenant=")
    const short = publicPageUrl("eclat", "https://www.detailflow.fr")
    expect(short).toBe("https://www.detailflow.fr/r/eclat")
    const shown = cardPublicUrl(p.publicUrl, short, true)
    expect(shown).toBe(short)
    expect(shown).not.toContain("?tenant=")
    // Entreprise suspendue ou archivée : adresse de présentation (jamais une page introuvable).
    expect(cardPublicUrl(p.publicUrl, short, false)).toBe(p.publicUrl)
    // Compte avec un site : le lien de réservation reste /r/<slug>.
    expect(cardPublicUrl("https://v", short, true)).toBe(short)
    expect(cardPublicUrl("https://v", short, false)).toBe("https://v")
  })
})
