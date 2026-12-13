import Link from "next/link"
import { cn } from "@/lib/utils"

/** L121 — onglets de « Clients » : « Mes clients » / « Prospects pros » (aucune nouvelle entrée de menu). */
export function ClientsTabs({ active, clientsHref, prospectsHref }: { active: "clients" | "prospects"; clientsHref: string; prospectsHref: string }) {
  const tab = (on: boolean) =>
    cn(
      "-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-semibold",
      on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    )
  return (
    <nav aria-label="Clients" className="flex gap-1 border-b border-border">
      <Link href={clientsHref} className={tab(active === "clients")} aria-current={active === "clients" ? "page" : undefined}>
        Mes clients
      </Link>
      <Link href={prospectsHref} className={tab(active === "prospects")} aria-current={active === "prospects" ? "page" : undefined}>
        Prospects pros
      </Link>
    </nav>
  )
}
