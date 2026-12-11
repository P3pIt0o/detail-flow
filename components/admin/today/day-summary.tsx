/** L105 — montant compact : sans décimales quand il est rond (« 210 € », « 89,50 € »). */
export function compactMoney(cents: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
    .format(cents / 100)
    .replace(/ | /g, " ")
}

export type DayRoute = { km: number; minutes: number; approximate: boolean }

function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`
}

/** L105 — chiffres de la journée sur une ligne : véhicules, montant prévu, route. */
export function DaySummary({
  vehicleCount,
  dayTotalCents,
  route,
}: {
  vehicleCount: number
  dayTotalCents: number
  route: DayRoute | null
}) {
  const cells: { value: string; label: string }[] = [
    { value: String(vehicleCount), label: vehicleCount > 1 ? "véhicules" : "véhicule" },
    { value: compactMoney(dayTotalCents), label: "prévus" },
  ]
  if (route) {
    cells.push({
      value: `${route.approximate ? "environ " : ""}${Math.round(route.km)} km · ${duration(route.minutes)}`,
      label: "sur la route",
    })
  }
  return (
    <section aria-label="Votre journée" className="rounded-2xl border border-border bg-card p-4">
      <dl className={cells.length === 3 ? "grid grid-cols-3 gap-2 text-center" : "grid grid-cols-2 gap-2 text-center"}>
        {cells.map((c) => (
          <div key={c.label} className="flex min-w-0 flex-col">
            <dt className="order-2 text-sm text-muted-foreground">{c.label}</dt>
            <dd className="order-1 text-base font-bold tabular-nums text-foreground">{c.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
