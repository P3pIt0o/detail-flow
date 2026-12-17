import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L194 — ville affichée sur la page de réservation : écriture limitée au tenant
 * du membre connecté, texte nettoyé, aperçu identique à la page publique.
 */

const TENANT_A = 101
const TENANT_B = 202

const state = vi.hoisted(() => ({
  tenantId: 101,
  cities: {} as Record<number, string | null>,
  updates: 0,
}))

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>()
  return { ...actual, eq: (col: { name: string }, val: unknown) => ({ col: col.name, val }) }
})

vi.mock("@/lib/admin", () => ({
  requireCompanyMember: vi.fn(async () => ({ tenant: { id: state.tenantId }, role: "OWNER" })),
}))

vi.mock("@/lib/db", () => ({
  db: {
    update: () => ({
      set: (set: { city: string }) => ({
        where: async (w: { col: string; val: number }) => {
          if (w.col !== "id") throw new Error("écriture non filtrée par entreprise")
          state.cities[w.val] = set.city
          state.updates++
        },
      }),
    }),
  },
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/booking/location", () => ({ saveLocationConfig: vi.fn() }))

import { saveDisplayCity } from "@/app/admin/(dashboard)/parametres/location-actions"
import { DISPLAY_CITY_MAX, displayCityPreview, sanitizeDisplayCity } from "@/lib/booking/location-shared"
import { linkPracticalInfo } from "@/lib/booking-link/view"

beforeEach(() => {
  state.tenantId = TENANT_A
  state.cities = { [TENANT_A]: "Pottes", [TENANT_B]: "Lyon" }
  state.updates = 0
})

describe("L194 — enregistrement de la ville affichée", () => {
  it("écrit la ville du tenant A seulement, B reste inchangé", async () => {
    const res = await saveDisplayCity("  Celles &   Tournai ")
    expect(res).toEqual({ ok: true, value: "Celles & Tournai" })
    expect(state.cities).toEqual({ [TENANT_A]: "Celles & Tournai", [TENANT_B]: "Lyon" })
  })

  it("ignore tout identifiant d'entreprise envoyé par le navigateur", async () => {
    const res = await saveDisplayCity({ city: "Gand", companyId: TENANT_B })
    expect(res.ok).toBe(false)
    expect(state.updates).toBe(0)
  })

  it("refuse une valeur vide avec un message clair, sans écriture", async () => {
    for (const raw of ["", "   ", "\n\t", "​", undefined, null, 12]) {
      expect(await saveDisplayCity(raw)).toEqual({ ok: false, error: "Indiquez la ville ou la zone à afficher." })
    }
    expect(state.updates).toBe(0)
  })

  it("accepte 80 caractères, refuse 81 sans tronquer", async () => {
    expect(DISPLAY_CITY_MAX).toBe(80)
    expect((await saveDisplayCity("a".repeat(80))).ok).toBe(true)
    const res = await saveDisplayCity("a".repeat(81))
    expect(res).toEqual({ ok: false, error: "Texte trop long (80 caractères max)." })
    expect(state.updates).toBe(1)
  })

  it("nettoie les caractères de contrôle et refuse < >", () => {
    expect(sanitizeDisplayCity("Celles\n&\u0000 Tournai‮")).toEqual({ ok: true, value: "Celles & Tournai" })
    expect(sanitizeDisplayCity("<script>").ok).toBe(false)
  })
})

describe("L194 — aperçu sous le champ", () => {
  it("reprend le texte de la page publique quand la zone est affichable", () => {
    const zone = { mobile: true, maxDistanceKm: 70.5 }
    const publicLine = linkPracticalInfo({
      ...zone,
      city: "Celles & Tournai",
      hours: [],
      paymentPlan: null,
      depositMethods: null,
    })[0].lines[0]
    expect(displayCityPreview("Celles & Tournai", zone)).toBe(publicLine)
  })

  it("sans déplacement ou sans adresse de départ : la valeur seule", () => {
    expect(displayCityPreview("Tournai", { mobile: false, maxDistanceKm: 70 })).toBe("Tournai")
    expect(displayCityPreview("Tournai", { mobile: true, maxDistanceKm: null })).toBe("Tournai")
    expect(displayCityPreview("Tournai", { mobile: true, maxDistanceKm: 0 })).toBe("Tournai")
  })
})
