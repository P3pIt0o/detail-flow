import { buildWeeks, countActive, countByPlan, relaunchCopyText, relaunchList, type TenantFacts } from "@/lib/super-admin/acquisition"
import { AcquisitionCopyButton } from "./acquisition-copy-button"

const day = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" })
const fullDay = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris" })

const CARD = "rounded-xl border border-border bg-card p-4"

const SERIES = [
  { key: "signups", label: "Inscriptions", color: "bg-primary" },
  { key: "configured", label: "Pages configurées", color: "bg-primary/60" },
  { key: "firstBookings", label: "1res réservations", color: "bg-primary/30" },
] as const

export function AcquisitionDashboard({ tenants, now }: { tenants: TenantFacts[]; now: Date }) {
  const weeks = buildWeeks(tenants, now)
  const relaunch = relaunchList(tenants, now)
  const plans = countByPlan(tenants)
  const total = (key: (typeof SERIES)[number]["key"]) => weeks.reduce((sum, w) => sum + w[key], 0)
  const peak = Math.max(1, ...weeks.flatMap((w) => SERIES.map((s) => w[s.key])))
  const kpis = [
    { label: "Inscriptions (12 sem.)", short: "Inscriptions", value: total("signups") },
    { label: "Pages configurées", short: "Pages configurées", value: total("configured") },
    { label: "Avec 1re réservation", short: "1re réservation", value: total("firstBookings") },
    { label: "Actifs sur 30 jours", short: "Actifs 30 j", value: countActive(tenants, now) },
  ]

  return (
    <div className="space-y-4" data-page="acquisition">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className={CARD}>
            <p className="text-3xl font-bold">{k.value}</p>
            <p className="text-xs text-muted-foreground">
              <span className="sm:hidden">{k.short}</span>
              <span className="hidden sm:inline">{k.label}</span>
            </p>
          </div>
        ))}
      </div>

      <p className="hidden rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-700 sm:block">
        « Actifs » : réservation ou connexion récente (connexion = approximatif).
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <section className={`${CARD} sm:col-span-2`}>
          <h2 className="font-semibold">Par semaine</h2>
          <ul className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {SERIES.map((s) => (
              <li key={s.key} className="flex items-center gap-1">
                <span className={`size-2 rounded-sm ${s.color}`} aria-hidden="true" />
                {s.label}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex h-24 items-end gap-1.5" aria-hidden="true">
            {weeks.map((w) => (
              <div
                key={w.start.toISOString()}
                className="flex h-full flex-1 items-end gap-px"
                title={`Semaine du ${day(w.start)} : ${SERIES.map((s) => `${s.label} ${w[s.key]}`).join(", ")}`}
              >
                {SERIES.map((s) => (
                  <span key={s.key} className={`flex-1 rounded-t-sm ${s.color}`} style={{ height: `${(w[s.key] / peak) * 100}%` }} />
                ))}
              </div>
            ))}
          </div>
          {/* Les valeurs exactes restent lisibles au lecteur d'écran. */}
          <table className="sr-only">
            <caption>Valeurs par semaine</caption>
              <thead>
                <tr>
                  <th>Semaine du</th>
                  {SERIES.map((s) => (
                    <th key={s.key}>
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...weeks].reverse().map((w) => (
                  <tr key={w.start.toISOString()}>
                    <td>{day(w.start)}</td>
                    {SERIES.map((s) => (
                      <td key={s.key}>
                        {w[s.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
          </table>
        </section>

        <section className={CARD}>
          <h2 className="font-semibold">Par formule</h2>
          <ul className="mt-2 text-sm">
            {plans.map((p) => (
              <li key={p.label} className="flex justify-between border-b border-border py-1">
                <span>{p.label}</span>
                <span className="font-medium">{p.count}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={CARD}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">À relancer ({relaunch.length})</h2>
          <AcquisitionCopyButton text={relaunchCopyText(relaunch)} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-2 font-medium">Entreprise</th>
                <th className="p-2 font-medium">Inscrit le</th>
                <th className="hidden p-2 font-medium sm:table-cell">Étape</th>
                <th className="p-2 font-medium">
                  <span className="sm:hidden">E-mail</span>
                  <span className="hidden sm:inline">E-mail du compte</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {relaunch.length === 0 && (
                <tr>
                  <td className="p-2 text-muted-foreground" colSpan={4}>
                    Personne à relancer.
                  </td>
                </tr>
              )}
              {relaunch.map((r) => (
                <tr key={r.companyId} className="border-t border-border">
                  <td className="p-2">{r.name}</td>
                  <td className="p-2">
                    <span className="sm:hidden">{day(r.createdAt)}</span>
                    <span className="hidden sm:inline">{fullDay(r.createdAt)}</span>
                  </td>
                  <td className="hidden p-2 sm:table-cell">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{r.stage}</span>
                  </td>
                  <td className="p-2">{r.email ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 hidden text-xs text-muted-foreground sm:block">
          « Copier » = une ligne par entreprise : nom, date, étape, e-mail. Aucun message de relance.
        </p>
        <p className="mt-2 text-xs text-muted-foreground sm:hidden">
          Mobile : la colonne « Étape » est masquée dans le tableau mais incluse dans « Copier ».
        </p>
      </section>
    </div>
  )
}
