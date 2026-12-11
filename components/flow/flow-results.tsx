import type { ResultsView } from "@/lib/flow/agent/missions"
import { flowCardClass } from "./flow-ui"

/** L147 — « Ce que Flow vous a rapporté » : vraies données des 30 derniers jours, jamais d'estimation. */
export function FlowResults({ results }: { results: ResultsView }) {
  return (
    <section aria-labelledby="flow-results-title" className={flowCardClass}>
      <h2 id="flow-results-title" className="text-lg font-semibold text-foreground">
        {results.title}
      </h2>
      {results.lines.length ? (
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-base text-foreground">
          {results.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : (
        <>
          <p className="mt-2 text-base text-foreground">{results.empty}</p>
          {results.suggestion ? <p className="text-sm text-muted-foreground">{results.suggestion}</p> : null}
        </>
      )}
    </section>
  )
}
