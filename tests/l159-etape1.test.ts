import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { serviceKind, washServices } from "@/lib/booking/v2"

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8")
const svc = (slug: string) => ({ slug })

describe("L159 — étape 1 : Intérieur / Extérieur, sans textile", () => {
  it("regroupe par type et retire tout le textile", () => {
    const all = ["interieur-eco", "interieur-premium", "exterieur-eco", "exterieur-excellence", "canape-2-3-places", "canape-5-places-et-plus"].map(svc)
    expect(washServices(all).map((s) => s.slug)).toEqual(["interieur-eco", "interieur-premium", "exterieur-eco", "exterieur-excellence"])
    expect(serviceKind(svc("interieur-eco"))).toBe("interieur")
    expect(serviceKind(svc("exterieur-excellence"))).toBe("exterieur")
    expect(serviceKind(svc("canape-2-3-places"))).toBeNull()
  })

  it("la page de réservation ne change que pour le thème Cleanyzer (neon)", () => {
    const page = read("app/(site)/reservation/page.tsx")
    expect(page).toContain("perVehicleService={neon}")
    expect(page).toContain("neon ? washServices(services) : services")
    expect(page).toContain("neon ? sortVehicleTypesCitadineBerlineSuv(vehicleTypes) : vehicleTypes")
  })

  it("sans le paramètre, l'étape 1 reste la liste historique", () => {
    const step = read("components/booking-v2/step-service.tsx")
    expect(step).toContain("groupByKind = false")
    expect(read("components/booking-v2/booking-v2.tsx")).toContain("groupByKind={props.perVehicleService}")
  })
})
