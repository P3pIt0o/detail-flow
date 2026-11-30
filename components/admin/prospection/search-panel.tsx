"use client"

import { useState, useTransition } from "react"
import { addProspectFromSearchAction, searchProsAction, type SearchActionResult } from "@/app/admin/(dashboard)/clients/prospects/actions"
import { PROSPECT_TARGETS, SEARCH_RADII, TARGETS, type ProspectTarget, type SearchRadius } from "@/lib/prospection/targets"
import { CIBLES_PRO } from "@/lib/prospection/conseils"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { TipCard } from "./tip-card"
import { cn } from "@/lib/utils"

/** L121 — « Trouver des pros près de chez moi » (la recherche se fait côté serveur). */
export function SearchPanel() {
  const [target, setTarget] = useState<ProspectTarget>("garages")
  const [radius, setRadius] = useState<SearchRadius>(10)
  const [result, setResult] = useState<SearchActionResult | null>(null)
  const [added, setAdded] = useState<Record<string, string>>({})
  const [pending, start] = useTransition()

  const chip = (on: boolean) =>
    cn(
      "inline-flex min-h-10 items-center rounded-full border px-3 text-sm",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-primary",
    )

  function search() {
    start(async () => {
      setAdded({})
      setResult(await searchProsAction(target, radius))
    })
  }

  function add(siret: string) {
    start(async () => {
      const r = await addProspectFromSearchAction(siret)
      setAdded((s) => ({ ...s, [siret]: r.ok ? "Ajouté" : (r.message ?? "Ajout impossible") }))
    })
  }

  const tip = CIBLES_PRO[target]

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="text-sm font-medium text-foreground">Type de pro</legend>
        <div className="mt-1 flex flex-wrap gap-1">
          {PROSPECT_TARGETS.map((t) => (
            <button key={t} type="button" className={chip(target === t)} aria-pressed={target === t} onClick={() => setTarget(t)}>
              {TARGETS[t].label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-medium text-foreground">
          Rayon
          <select
            className="mt-1 block min-h-11 rounded-lg border border-border bg-card px-3 text-base"
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value) as SearchRadius)}
          >
            {SEARCH_RADII.map((r) => (
              <option key={r} value={r}>
                {r} km
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={btnPrimary} onClick={search} disabled={pending}>
          {pending ? "Recherche…" : "Rechercher"}
        </button>
      </div>

      {result && !result.ok ? (
        <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm text-destructive">
          {result.message}
        </p>
      ) : null}

      {result?.ok ? (
        result.results.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune entreprise trouvée dans ce rayon. Essayez un rayon plus grand.</p>
        ) : (
          <>
            <ul className="grid gap-2 lg:grid-cols-2">
              {result.results.map((r) => {
                const done = added[r.siret]
                const inList = r.inList || done === "Ajouté"
                return (
                  <li key={r.siret} className="rounded-xl border border-border bg-card p-3">
                    <p className="font-semibold text-foreground">{r.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {[r.address, `${r.distanceKm.toLocaleString("fr-FR")} km`].filter(Boolean).join(" · ")}
                    </p>
                    {inList ? (
                      <span className={cn(btnOutline, "mt-2 pointer-events-none opacity-70")}>Déjà dans ma liste</span>
                    ) : (
                      <button type="button" className={cn(btnPrimary, "mt-2")} onClick={() => add(r.siret)} disabled={pending}>
                        Ajouter à ma liste
                      </button>
                    )}
                    {done && done !== "Ajouté" ? <p className="mt-1 text-sm text-destructive">{done}</p> : null}
                  </li>
                )
              })}
            </ul>
            {result.note ? <p className="text-sm text-muted-foreground">{result.note}</p> : null}
          </>
        )
      ) : null}

      <TipCard text={`${tip.cible} : ${tip.pourquoi}`} />
      <p className="text-xs text-muted-foreground">
        Source : Recherche d&apos;entreprises (data.gouv.fr). Aucune adresse e-mail n&apos;est collectée : vous ajoutez vous-même les
        coordonnées que le pro vous donne.
      </p>
    </div>
  )
}
