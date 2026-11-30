"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import type { ProspectView } from "@/lib/flow/angles"
import { DEFAULT_RADIUS_KM, PROSPECT_RADII_KM } from "@/lib/flow/prospects"
import { searchProspectsAction } from "@/app/admin/(dashboard)/flow/prospects/actions"
import { FlowBadge } from "./flow-ui"
import { ProspectCard } from "./prospect-card"

/**
 * L126 — « Trouver des prospects » : une question par écran (type d'entreprise
 * + rayon pré-rempli), puis les résultats ajoutés aux prospects. La liste
 * « Mes prospects Flow » reste visible dessous (relances dues en premier).
 */

export type FinderCategory = { id: string; label: string; hint: string }

export function ProspectsFinder({
  categories,
  address,
  remaining,
  quotaText,
  disabledReason,
  prospects,
  tenant,
}: {
  /** « Vous avez fait vos N recherches du jour. Revenez demain. » */
  quotaText: string
  /** Du plus adapté au moins adapté (classement serveur). */
  categories: FinderCategory[]
  address: string | null
  remaining: number
  /** Message affiché à la place du bouton (clé absente, quota, adresse manquante…). */
  disabledReason: { text: string; needsAddress?: boolean } | null
  prospects: ProspectView[]
  tenant: string | null
}) {
  const router = useRouter()
  const [category, setCategory] = useState(categories[0]?.id ?? "")
  const [radius, setRadius] = useState<number>(DEFAULT_RADIUS_KM)
  const [left, setLeft] = useState(remaining)
  const [error, setError] = useState<{ text: string; needsAddress?: boolean } | null>(disabledReason)
  const [result, setResult] = useState<{ banner: string; prospects: ProspectView[] } | null>(null)
  const [pending, start] = useTransition()

  function search() {
    start(async () => {
      const r = await searchProspectsAction({ category, radiusKm: radius })
      if (!r.ok) {
        setError({ text: r.error, needsAddress: r.needsAddress })
        return
      }
      setError(null)
      setLeft(r.remaining)
      const head = r.added === 1 ? `1 ajouté à vos prospects.` : `${r.added} ${r.plural} ajoutés à vos prospects.`
      // « déjà là » inclut un contact existant du CRM (même téléphone), qui n'est pas recréé ici.
      const tail = r.existing > 0 ? ` ${r.existing} ${r.existing > 1 ? "étaient" : "était"} déjà dans vos contacts.` : ""
      setResult({ banner: r.added === 0 && r.existing === 0 ? "Aucun résultat dans ce rayon. Essayez plus loin." : head + tail, prospects: r.prospects })
      router.refresh()
    })
  }

  const settingsHref = withTenant("/admin/parametres", tenant)

  return (
    <div className="flex flex-col gap-6 pb-24 sm:pb-0">
      <FlowBadge />
      {result ? (
        <section className="flex flex-col gap-3">
          <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-900">
            {result.banner}
          </p>
          <div className="flex flex-col gap-3">
            {result.prospects.map((p) => (
              <ProspectCard key={p.id} prospect={p} tenant={tenant} />
            ))}
          </div>
          <div className="fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-background via-background p-4 sm:static sm:bg-none sm:p-0">
            <button type="button" onClick={() => setResult(null)} className={cn(btnOutline, "w-full")}>
              Nouvelle recherche
            </button>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-4">
          <header>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Qui voulez-vous démarcher ?</h1>
            {address ? <p className="text-sm text-muted-foreground">Autour de : {address}</p> : null}
          </header>
          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Type d'entreprise">
              {categories.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={category === c.id}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "flex min-h-14 items-center justify-between gap-2 rounded-2xl border bg-card px-4 py-2 text-left",
                    category === c.id ? "border-2 border-primary bg-primary/5" : "border-border",
                  )}
                >
                  <span className="flex flex-col">
                    <span className="text-base text-foreground">{c.label}</span>
                    <small className="text-sm text-muted-foreground">{c.hint}</small>
                  </span>
                  {i === 0 ? (
                    <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">Le plus adapté</span>
                  ) : null}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:rounded-2xl sm:border sm:border-border sm:bg-card sm:p-4">
              <b className="text-foreground">Jusqu&apos;à quelle distance ?</b>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Distance">
                {PROSPECT_RADII_KM.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={radius === r}
                    onClick={() => setRadius(r)}
                    className={cn(
                      "min-h-11 rounded-full border px-4 font-semibold",
                      radius === r ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
                    )}
                  >
                    {r} km
                  </button>
                ))}
              </div>
              {!error && left > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {left > 1 ? `${left} recherches restantes aujourd'hui` : "1 recherche restante aujourd'hui"}
                </p>
              ) : null}
              <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 bg-gradient-to-t from-background via-background p-4 sm:static sm:bg-none sm:p-0">
                {error ? (
                  <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
                    {error.text}{" "}
                    {error.needsAddress ? (
                      <Link href={settingsHref} className="font-semibold underline">
                        Ajouter mon adresse
                      </Link>
                    ) : null}
                  </p>
                ) : left <= 0 ? (
                  <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
                    {quotaText}
                  </p>
                ) : null}
                {/* Bloqué (clé absente, adresse manquante, quota épuisé) : pas de bouton ; erreur passagère : on peut réessayer. */}
                {disabledReason || error?.needsAddress || left <= 0 ? null : (
                  <button type="button" disabled={pending || !category} onClick={search} className={cn(btnPrimary, "w-full")}>
                    {pending ? "Recherche…" : "Chercher"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {prospects.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-foreground">Mes prospects Flow</h2>
          {prospects.map((p) => (
            <ProspectCard key={p.id} prospect={p} tenant={tenant} />
          ))}
        </section>
      ) : null}
    </div>
  )
}
