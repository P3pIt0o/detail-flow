import Link from "next/link"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"

export const FLOW_TABS = [
  { key: "today", href: "/admin/flow", label: "Aujourd'hui" },
  { key: "pros", href: "/admin/flow/clients-pros", label: "Clients pros" },
  { key: "settings", href: "/admin/flow/reglages", label: "Réglages" },
] as const
export type FlowTab = (typeof FLOW_TABS)[number]["key"]

/** L156 — l'unique navigation de Flow. `managers` : l'onglet Réglages est réservé au gérant. */
export function FlowTabs({ active, tenant, managers = true }: { active: FlowTab; tenant: string | null; managers?: boolean }) {
  return (
    <header className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
      <nav aria-label="Flow" className="flex gap-1 rounded-2xl border border-border bg-card p-1">
        {FLOW_TABS.filter((t) => managers || t.key !== "settings").map((t) => (
          <Link
            key={t.key}
            href={withTenant(t.href, tenant)}
            aria-current={t.key === active ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-xl px-2 text-sm font-semibold",
              t.key === active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  )
}
