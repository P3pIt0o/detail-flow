import { buildWeeks, countActive, countByPlan, relaunchCopyText, relaunchList, type TenantFacts } from "@/lib/super-admin/acquisition"
import { AcquisitionCopyButton } from "./acquisition-copy-button"

const fmt = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" })

export function AcquisitionDashboard({ tenants, now }: { tenants: TenantFacts[]; now: Date }) {
  const weeks = buildWeeks(tenants, now)
  const relaunch = relaunchList(tenants, now)
  const plans = countByPlan(tenants)

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">Tenants actifs (30 j)</p>
          <p className="text-3xl font-semibold">{countActive(tenants, now)}</p>
          <p className="text-xs text-muted-foreground">Approximatif : réservation ou connexion récente.</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">Par formule</p>
          <ul className="mt-1 text-sm">
            {plans.map((p) => (
              <li key={p.label} className="flex justify-between">
                <span>{p.label}</span>
                <span className="font-medium">{p.count}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <section>
        <h2 className="mb-2 text-lg font-semibold">12 dernières semaines</h2>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-3">Semaine du</th>
                <th className="p-3">Inscriptions</th>
                <th className="p-3">Pages configurées</th>
                <th className="p-3">1res réservations</th>
              </tr>
            </thead>
            <tbody>
              {[...weeks].reverse().map((w) => (
                <tr key={w.start.toISOString()} className="border-t border-border">
                  <td className="p-3">{fmt(w.start)}</td>
                  <td className="p-3">{w.signups}</td>
                  <td className="p-3">{w.configured}</td>
                  <td className="p-3">{w.firstBookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-semibold">À relancer ({relaunch.length})</h2>
          <AcquisitionCopyButton text={relaunchCopyText(relaunch)} />
        </div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-3">Entreprise</th>
                <th className="p-3">Inscrit le</th>
                <th className="p-3">Étape</th>
                <th className="p-3">Raison</th>
                <th className="p-3">E-mail</th>
              </tr>
            </thead>
            <tbody>
              {relaunch.length === 0 && (
                <tr>
                  <td className="p-3 text-muted-foreground" colSpan={5}>
                    Personne à relancer.
                  </td>
                </tr>
              )}
              {relaunch.map((r) => (
                <tr key={r.companyId} className="border-t border-border">
                  <td className="p-3">{r.name}</td>
                  <td className="p-3">{fmt(r.createdAt)}</td>
                  <td className="p-3">{r.stage}</td>
                  <td className="p-3">{r.reason}</td>
                  <td className="p-3">{r.email ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
