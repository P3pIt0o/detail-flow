import Link from "next/link"
import { Navigation } from "lucide-react"
import type { DayBrief as Brief } from "@/lib/flow/store"
import { PACK_TEXTS } from "@/lib/flow/packs/detailing/products"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { displayPersonName } from "@/lib/admin/person-name"
import { cn } from "@/lib/utils"

const card = "rounded-2xl border border-border bg-card p-4"

function duration(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`
}

/** L131 — point du jour Flow : tournée, produits à commander, invitation à saisir ses produits. */
export function DayBrief({ brief, productsHref }: { brief: Brief; productsHref: string }) {
  const { tour, lowProducts, invite } = brief
  const alerts = brief.alerts ?? []
  if (!tour && !lowProducts.length && !alerts.length && !invite) return null
  return (
    <section aria-labelledby="flow-brief-title" className="flex flex-col gap-3">
      <h2 id="flow-brief-title" className="sr-only">
        Point du jour
      </h2>
      {tour ? (
        <div className={cn(card, "border-primary/40")}>
          <p className="text-base font-semibold text-foreground">Flow · votre tournée</p>
          <ol className="mt-2 flex flex-col gap-1 text-base text-foreground">
            {tour.stops.map((s, i) => (
              <li key={s.id}>
                {i + 1}. {displayPersonName(s.name)}{" "}
                <span className="text-muted-foreground">({s.time})</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-muted-foreground">
            {tour.approximate ? "Environ " : ""}
            {duration(tour.minutes)} de route au total.
            {tour.differsFromSchedule ? " Cet ordre diffère de vos horaires : les heures convenues ne changent pas." : ""}
          </p>
          <a href={tour.url} target="_blank" rel="noopener noreferrer" className={cn(btnPrimary, "mt-3 w-full sm:w-auto")}>
            <Navigation className="size-5" aria-hidden="true" />
            Ouvrir l&apos;itinéraire
          </a>
        </div>
      ) : null}
      {alerts.map((a) => (
        <div key={a.id} className={card}>
          <p className="text-base text-foreground">{a.message}</p>
          {a.kind === "saving" ? (
            <Link href={productsHref} className={cn(btnOutline, "mt-3 w-full sm:w-auto")}>
              Voir mes produits
            </Link>
          ) : null}
        </div>
      ))}
      {lowProducts.map((p) => (
        <div key={p.name} className={card}>
          <p className="text-base text-foreground">
            Il vous reste environ {p.remainingJobs} {p.remainingJobs > 1 ? PACK_TEXTS.jobsWord : PACK_TEXTS.jobWord} avec votre{" "}
            {p.name.toLowerCase()} : pensez à commander.
          </p>
          <Link href={productsHref} className={cn(btnOutline, "mt-3 w-full sm:w-auto")}>
            Voir mes produits
          </Link>
        </div>
      ))}
      {invite ? (
        <div className={card}>
          <p className="text-base text-foreground">{PACK_TEXTS.invite}</p>
          <Link href={productsHref} className={cn(btnPrimary, "mt-3 w-full sm:w-auto")}>
            Ajouter mes produits
          </Link>
        </div>
      ) : null}
    </section>
  )
}
