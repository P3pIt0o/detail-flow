import { cn } from "@/lib/utils"
import type { PublicReview, PublicReviews } from "@/lib/booking-link/review-summary.server"

const score = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })
const updatedOn = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })

function Review({ review }: { review: PublicReview }) {
  return (
    <>
      {review.text.trim() && <p className="whitespace-pre-line text-sm text-foreground">« {review.text.trim()} »</p>}
      <p className="mt-1 text-xs text-muted-foreground">
        {review.authorName} · {review.rating} sur 5
      </p>
    </>
  )
}

/** L157 — « Ce qu'en disent les clients » : avis réels de l'entreprise, masqué sinon. */
export function BookingLinkReviews({ data }: { data: PublicReviews | null }) {
  if (!data) return null
  const { average, count, latest, reviews, summary } = data
  return (
    <section className="mt-8" aria-labelledby="link-reviews-title">
      <h2 id="link-reviews-title" className="mb-3 text-xl font-bold text-foreground">
        Ce qu&apos;en disent les clients
      </h2>
      <div className="rounded-2xl border border-border bg-card p-4">
        <p>
          <span className="text-3xl font-bold text-foreground">{score(average)}</span>{" "}
          <span className="text-sm text-muted-foreground">
            sur 5 · {count} avis
          </span>
        </p>
        {summary && (
          <div className="mt-3">
            <p className="text-sm leading-relaxed text-foreground">{summary.text}</p>
            {summary.points.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {summary.points.map((p) => (
                  <li
                    key={p.label}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold",
                      p.negative ? "border-amber-400 bg-amber-100 text-amber-900" : "border-border bg-muted text-foreground",
                    )}
                  >
                    {p.label} · {p.count}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Résumé automatique des {summary.count}{" "}
              {summary.latestOnly ? "derniers avis commentés" : summary.count < count ? "avis commentés" : "avis clients"}
              {summary.updatedAt ? `, mis à jour le ${updatedOn(summary.updatedAt)}` : ""}
            </p>
          </div>
        )}
        <div className="mt-3 border-t border-border pt-3">
          <Review review={latest} />
        </div>
        {count > 1 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-primary">Voir les {count} avis</summary>
            <ul className="mt-3 flex flex-col gap-3">
              {reviews.map((r) => (
                <li key={r.id} className="border-t border-border pt-3">
                  <Review review={r} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  )
}
