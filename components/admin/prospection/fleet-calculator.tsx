"use client"

import { useMemo, useState } from "react"
import { computeFleetPrice, parseEurosToCents, FLEET_MAX_VEHICLES, FLEET_MAX_VISITS_PER_MONTH } from "@/lib/prospection/fleet"
import { formatPrice } from "@/lib/format"

const field = "mt-1 block w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground focus:border-primary focus:outline-none"
const label = "block text-sm font-medium text-foreground"

const ERRORS: Record<string, string> = {
  vehicles: `Nombre de véhicules : de 1 à ${FLEET_MAX_VEHICLES}.`,
  visitsPerMonth: `Passages par mois : de 1 à ${FLEET_MAX_VISITS_PER_MONTH}.`,
  unitPriceCents: "Prix par passage invalide.",
  employeeMonthlyCostCents: "Coût du salarié invalide.",
}

/** L121 — prix pour une flotte : véhicules × passages × prix. Aucune remise, aucun montant inventé. */
export function FleetCalculator({ services }: { services: Array<{ id: number; name: string; priceCents: number }> }) {
  const [vehicles, setVehicles] = useState("")
  const [visits, setVisits] = useState("")
  const [unit, setUnit] = useState("")
  const [employee, setEmployee] = useState("")

  const result = useMemo(() => {
    if (!vehicles || !visits || !unit) return null
    const unitCents = parseEurosToCents(unit)
    const empCents = parseEurosToCents(employee)
    return computeFleetPrice({
      vehicles: Number(vehicles),
      visitsPerMonth: Number(visits),
      unitPriceCents: unitCents === null ? Number.NaN : unitCents,
      employeeMonthlyCostCents: empCents,
    })
  }, [vehicles, visits, unit, employee])

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <label className={label}>
          Nombre de véhicules
          <input className={field} inputMode="numeric" value={vehicles} onChange={(e) => setVehicles(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className={label}>
          Passages par mois (par véhicule)
          <input className={field} inputMode="numeric" value={visits} onChange={(e) => setVisits(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className={label}>
          Prix par passage (€)
          <input className={field} inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </label>
        {services.length > 0 ? (
          <label className={label}>
            Ou reprendre le prix d&apos;une prestation
            <select className={field} defaultValue="" onChange={(e) => {
              const s = services.find((x) => String(x.id) === e.target.value)
              if (s) setUnit((s.priceCents / 100).toFixed(2).replace(".", ","))
            }}>
              <option value="">Choisir une prestation</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatPrice(s.priceCents)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={label}>
          Coût mensuel d&apos;un salarié qui ferait ce travail (€, facultatif)
          <input className={field} inputMode="decimal" value={employee} onChange={(e) => setEmployee(e.target.value)} />
        </label>
      </div>

      <div className="rounded-xl border border-primary/40 bg-primary/5 p-4" aria-live="polite">
        {!result ? (
          <p className="text-sm text-muted-foreground">Renseignez le nombre de véhicules, les passages et le prix pour voir le forfait.</p>
        ) : !result.ok ? (
          <p className="text-sm text-destructive">{ERRORS[result.field]}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Forfait mensuel</p>
            <p className="text-3xl font-bold tabular-nums text-foreground">{formatPrice(result.monthlyCents)}</p>
            <p className="text-sm text-muted-foreground">{result.visitsPerMonthTotal} passages par mois</p>
            {result.differenceCents !== null ? (
              <p className="mt-3 text-sm text-foreground">
                {result.differenceCents >= 0
                  ? `Écart avec le salarié : ${formatPrice(result.differenceCents)} de moins par mois pour votre client.`
                  : `Écart avec le salarié : ${formatPrice(-result.differenceCents)} de plus par mois. Mettez en avant le temps gagné, le rendu et la régularité.`}
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
