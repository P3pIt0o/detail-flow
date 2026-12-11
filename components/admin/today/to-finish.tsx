import Link from "next/link"
import { ChevronRight } from "lucide-react"
import type { ToFinishItem } from "@/lib/admin/today"

/** L105 — visites passées non clôturées : pour encaisser et noter le compte rendu. */
export function ToFinish({ data }: { data: { items: ToFinishItem[]; more: number } }) {
  return (
    <section aria-labelledby="to-finish-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="to-finish-title" className="text-sm font-semibold text-primary">
        Visites à terminer
      </h2>
      <p className="text-sm text-muted-foreground">Terminez-les pour encaisser et noter le compte rendu.</p>
      <ul className="mt-2 flex flex-col divide-y divide-border border-t border-border">
        {data.items.map((v) => (
          <li key={v.id}>
            <Link href={v.href} className="flex min-h-14 items-center gap-3 py-2 hover:text-primary">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base text-foreground">
                  {v.vehicle ? <span className="font-semibold">{v.vehicle}</span> : null}
                  {v.vehicle ? " · " : ""}
                  {v.name}
                </span>
                <span className="block text-sm text-muted-foreground">{v.date}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {data.more > 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          et {data.more} {data.more > 1 ? "autres" : "autre"}
        </p>
      ) : null}
    </section>
  )
}
