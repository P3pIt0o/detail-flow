import Link from "next/link"
import type { ProspectReminder } from "@/lib/prospection/store"

/** L121 — « Prospects à revoir » dans Aujourd'hui (3 rappels au plus, lien vers la fiche). */
export function RemindersCard({ items, total, hrefFor, listHref }: { items: ProspectReminder[]; total: number; hrefFor: (id: number) => string; listHref: string }) {
  if (items.length === 0) return null
  return (
    <section aria-label="Prospects à revoir" className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">Prospects à revoir</h2>
      <ul className="mt-2 divide-y divide-border">
        {items.map((r) => (
          <li key={r.id}>
            <Link href={hrefFor(r.id)} className="flex min-h-11 flex-col justify-center py-1 text-sm">
              <span className="font-semibold text-foreground">{r.name}</span>
              <span className="text-muted-foreground">{r.nextAction ?? "Action prévue"} · {r.nextActionDate}</span>
            </Link>
          </li>
        ))}
      </ul>
      {total > items.length ? (
        <Link href={listHref} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary">
          Voir les {total} prospects
        </Link>
      ) : null}
    </section>
  )
}
