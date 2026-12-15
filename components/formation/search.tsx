"use client"

import Link from "next/link"
import { useState } from "react"
import type { SearchEntry } from "@/lib/formation/shell-data"

/** Minuscules sans accents : « Céramique » trouve « ceramique ». */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
}

/** Requête vide = rien ; au plus 8 résultats. */
export function filterEntries(entries: SearchEntry[], query: string): SearchEntry[] {
  const q = normalize(query)
  if (!q) return []
  return entries.filter((e) => normalize(e.title).includes(q)).slice(0, 8)
}

export function FormationSearch({ entries, id }: { entries: SearchEntry[]; id: string }) {
  const [q, setQ] = useState("")
  const found = filterEntries(entries, q)
  return (
    <div role="search" className="relative w-full">
      <label className="sr-only" htmlFor={id}>Rechercher dans la formation</label>
      <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher" autoComplete="off" className="fm-field" />
      {q.trim() ? (
        <ul className="fm-results" aria-label="Résultats">
          {found.length ? (
            found.map((e) => (
              <li key={e.href}>
                <Link href={e.href} onClick={() => setQ("")} className="fm-link flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-[16px]">
                  <span>{e.title}</span>
                  <span className="fm-muted text-sm">{e.kind}</span>
                </Link>
              </li>
            ))
          ) : (
            <li className="fm-muted px-3 py-3 text-[16px]">Aucun résultat.</li>
          )}
        </ul>
      ) : null}
    </div>
  )
}
