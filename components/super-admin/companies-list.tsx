"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { CompanyCard, type CompanyCardData } from "@/components/super-admin/company-card"
import { COMPANY_FILTERS, companyCounters, filterCompanies, type CompanyFilter } from "@/lib/super-admin/company-filters"

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold text-foreground">{value}</p>
    </div>
  )
}

/**
 * Liste « Toutes les entreprises » : 3 chiffres, recherche et filtres, calculés
 * côté client sur les lignes déjà lues. Aucune requête ni action supplémentaire.
 */
export function CompaniesList({ companies, rootDomain, now }: { companies: CompanyCardData[]; rootDomain: string | null; now: number }) {
  const [filter, setFilter] = useState<CompanyFilter>("all")
  const [query, setQuery] = useState("")
  const counters = useMemo(() => companyCounters(companies, now), [companies, now])
  const shown = useMemo(() => filterCompanies(companies, filter, query, now), [companies, filter, query, now])

  const shownIds = new Set(shown.map((c) => c.id))

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-3 gap-2">
        <Counter label="Entreprises" value={counters.total} />
        <Counter label="Nouvelles (7 j)" value={counters.recent} />
        <Counter label="Sans réservation" value={counters.withoutBooking} />
      </div>

      <label className="relative block">
        <span className="sr-only">Rechercher une entreprise</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher une entreprise…"
          className="w-full rounded-lg border border-border bg-background py-2.5 pl-9 pr-3 text-sm text-foreground outline-none focus:border-primary"
        />
      </label>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtres">
        {COMPANY_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium ${
              filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:bg-muted"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {companies.length === 0 ? "Aucune entreprise pour le moment." : "Aucune entreprise ne correspond."}
        </div>
      )}
      {/* Cartes masquées et non démontées : un mot de passe provisoire affiché n'est pas perdu. */}
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {companies.map((c) => (
          <div key={c.id} className="min-w-0" hidden={!shownIds.has(c.id)}>
            <CompanyCard company={c} rootDomain={rootDomain} now={now} />
          </div>
        ))}
      </div>
    </div>
  )
}
