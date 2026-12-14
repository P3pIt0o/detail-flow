"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { ChevronRight, Search } from "lucide-react"
import { companyInitials, filterClients, CLIENT_TABS, type ClientTab } from "@/lib/super-admin/company-filters"

export type ClientRow = {
  id: number
  name: string
  slug: string
  ownerEmail: string | null
  city: string | null
  contact: string | null
  createdAt: Date
  billingMode: string | null
  subscriptionStatus: string | null
  status: string
  blockerLabel: string | null
  /** « relance 1/3 hier », « prochaine 16/12 »… calculé côté serveur. */
  state: string | null
  fillRequested: boolean
}

const day = (d: Date) => new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" })

/** Liste compacte du super-admin : une ligne par entreprise, toute la ligne ouvre la fiche. */
export function ClientsList({ rows, requests, requestCount }: { rows: ClientRow[]; requests: ReactNode; requestCount: number }) {
  const [tab, setTab] = useState<ClientTab>("relance")
  const [query, setQuery] = useState("")
  const shown = filterClients(rows, tab, query)
  const counts: Record<ClientTab, number> = {
    relance: filterClients(rows, "relance", "").length,
    all: rows.length,
    paid: filterClients(rows, "paid", "").length,
    requests: requestCount,
  }
  const empty = query.trim()
    ? "Aucune entreprise ne correspond. Essayez un autre nom, e-mail ou ville."
    : rows.length === 0
      ? "Aucune entreprise pour le moment. Créez la première avec « Créer une entreprise »."
      : tab === "relance"
        ? "Personne à relancer : toutes vos entreprises avancent."
        : "Aucune entreprise payante pour le moment."

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtres">
        {CLIENT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
              tab === t.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:bg-muted"
            }`}
          >
            {t.label} <span className="tabular-nums">{counts[t.key]}</span>
          </button>
        ))}
      </div>

      {tab !== "requests" && (
        <label className="relative block">
          <span className="sr-only">Rechercher une entreprise</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher une entreprise…"
            className="min-h-11 w-full rounded-lg border border-border bg-background py-2.5 pl-9 pr-3 text-base text-foreground outline-none focus:border-primary"
          />
        </label>
      )}

      {tab !== "requests" && shown.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>}
      {tab !== "requests" && shown.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {shown.map((c) => (
            <li key={c.id}>
              <Link href={`/super-admin/clients/${c.id}`} className="flex min-h-16 items-center gap-3 py-3 hover:bg-muted/50">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary" aria-hidden="true">
                  {companyInitials(c.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-foreground">{c.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[c.contact, c.city || `créée le ${day(c.createdAt)}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-right">
                  {c.fillRequested && <span className="rounded-full bg-primary px-2 py-0.5 text-sm font-medium text-primary-foreground">À remplir</span>}
                  {c.blockerLabel && <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-sm font-medium text-amber-400">{c.blockerLabel}</span>}
                  {c.state && <span className="text-sm tabular-nums text-muted-foreground">{c.state}</span>}
                </span>
                <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* Masquées et non démontées : un accès affiché après acceptation n'est pas perdu. */}
      <div hidden={tab !== "requests"}>{requests}</div>
    </div>
  )
}
