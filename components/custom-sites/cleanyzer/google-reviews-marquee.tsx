import type { ClzLiveReviews } from "./google-proof"

/**
 * L159 — Bandeau d'avis Google réels (au plus 5), défilement CSS doux en boucle.
 * Pause au survol/toucher ; avec « mouvement réduit », liste statique (voir app/globals.css).
 * La copie de la boucle est masquée aux lecteurs d'écran.
 */
function Stars({ n }: { n: number }) {
  return (
    <span className="clz-rev-stars" role="img" aria-label={`${n} sur 5`}>
      {"★".repeat(Math.round(n))}
      <span aria-hidden="true">{"☆".repeat(5 - Math.round(n))}</span>
    </span>
  )
}

function Card({ r, copy }: { r: ClzLiveReviews["reviews"][number]; copy: boolean }) {
  return (
    <li className="clz-rev-card" aria-hidden={copy ? true : undefined}>
      <Stars n={r.rating} />
      <p className="clz-rev-text">{r.text}</p>
      <p className="clz-rev-by">
        <b>{r.author}</b>
        {r.when ? <span> · {r.when}</span> : null}
      </p>
    </li>
  )
}

export function GoogleReviewsMarquee({ data }: { data: ClzLiveReviews | null }) {
  if (!data || data.reviews.length === 0) return null
  return (
    <div className="clz-rev" aria-label="Avis Google">
      <p className="clz-rev-head">
        <b>{data.rating.toFixed(1).replace(".", ",")} ★</b> sur Google{data.reviewCount ? ` · ${data.reviewCount} avis` : ""}
        {data.url ? (
          <>
            {" · "}
            <a href={data.url} target="_blank" rel="noopener noreferrer">
              Avis Google<span className="sr-only"> (nouvel onglet)</span>
            </a>
          </>
        ) : null}
      </p>
      <div className="clz-rev-viewport">
        <ul className="clz-rev-track">
          {data.reviews.map((r) => (
            <Card key={r.id} r={r} copy={false} />
          ))}
          {data.reviews.map((r) => (
            <Card key={`${r.id}-copy`} r={r} copy />
          ))}
        </ul>
      </div>
    </div>
  )
}
