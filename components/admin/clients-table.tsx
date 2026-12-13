"use client"

import { useEffect, useMemo, useState } from "react"
import { FLOW_EMPTY_SEARCH_DELAY_MS, emitFlowSignal } from "@/lib/flow/help"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Pencil, UserPlus } from "lucide-react"
import { Input } from "@/components/ui/input"
import { buttonVariants } from "@/components/ui/button"
import { formatPrice, formatDateShort } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"
import { cn } from "@/lib/utils"
import { clientMatchesQuery } from "@/lib/admin/client-crm"

type Client = {
  key: string
  /** id de la fiche `clients` (null pour un client issu uniquement d'une résa). */
  clientId: number | null
  /** Réservation représentative (ancrage d'une fiche virtuelle), sinon null. */
  anchorBookingId: number | null
  name: string
  email: string | null
  phone: string | null
  bookingsCount: number
  /** Montant réservé (réservations non annulées, hors données de démo). */
  reservedCents?: number
  lastDate: string | null
  source: "manual" | "booking" | "both"
  /** Véhicules et plaques (recherche). */
  vehicles?: string[]
}

const SOURCE_LABEL: Record<Client["source"], string> = {
  manual: "Fiche client",
  booking: "Réservations",
  both: "Fiche + réservations",
}

export function ClientsTable({
  clients,
  newHref,
  emptyText = "Aucun client pour le moment.",
  restricted = false,
}: {
  clients: Client[]
  /** L94 : Collaborateur → ni montants, ni modification, ni fiches réservées au gérant. */
  restricted?: boolean
  /** Lien « Ajouter un client » de l'état vide (déjà porteur de `?tenant=`). */
  newHref?: string
  /** Texte de la liste vide (ex. vue « Clients à relancer »). */
  emptyText?: string
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  // Conserve le tenant courant (slug) vers la fiche client. Jamais un companyId.
  const tenantParam = searchParams.get("tenant")
  const [query, setQuery] = useState("")

  const filtered = useMemo(() => {
    if (!query.trim()) return clients
    // L106 : sans accents, téléphone par chiffres (+33 compris), véhicule et plaque.
    return clients.filter((c) => clientMatchesQuery(c, query))
  }, [clients, query])

  // L125 : recherche sans résultat → l'aide de Flow peut proposer son aide (après une pause).
  const emptySearch = query.trim() !== "" && filtered.length === 0
  useEffect(() => {
    if (!emptySearch) return
    const t = setTimeout(() => emitFlowSignal("empty_search"), FLOW_EMPTY_SEARCH_DELAY_MS)
    return () => clearTimeout(t)
  }, [emptySearch, query])

  // Chemin de la fiche : fiche manuelle par clientId, sinon fiche virtuelle
  // ancrée sur une réservation représentative (jamais d'email/téléphone en URL).
  function detailHref(c: Client): string | null {
    if (c.clientId != null) return withTenant(`/admin/clients/${c.clientId}`, tenantParam)
    if (c.anchorBookingId != null && !restricted) return withTenant(`/admin/clients/reservation/${c.anchorBookingId}`, tenantParam)
    return null
  }

  const editHref = (c: Client) => withTenant(`/admin/clients/${c.clientId}/modifier`, tenantParam)
  const editClass =
    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"

  // Liste vide (aucun client du tout) : message + action suivante.
  if (clients.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border bg-card/50 px-4 py-12 text-center">
        <p className="text-sm text-muted-foreground">{emptyText}</p>
        {newHref ? (
          <Link href={newHref} className={cn(buttonVariants(), "h-11")}>
            <UserPlus className="size-4" aria-hidden="true" />
            Ajouter un client
          </Link>
        ) : null}
      </div>
    )
  }

  const noMatch = (
    <p className="px-4 py-10 text-center text-sm text-muted-foreground">
      Aucun client ne correspond. Vérifiez l&apos;orthographe ou effacez la recherche.
    </p>
  )

  return (
    <div className="space-y-4">
      <Input
        placeholder="Nom, téléphone, véhicule ou plaque…"
        aria-label="Rechercher un client"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="h-11 sm:max-w-xs"
      />

      {/* Téléphone : une carte par client ; toucher la carte ouvre la fiche. */}
      <div className="space-y-2 md:hidden">
        {filtered.length === 0
          ? noMatch
          : filtered.map((c) => {
              const href = detailHref(c)
              return (
                <div
                  key={c.key}
                  className="relative flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    {href ? (
                      <Link
                        href={href}
                        aria-label={`Ouvrir la fiche de ${c.name}`}
                        className="font-medium text-foreground after:absolute after:inset-0 after:rounded-xl"
                      >
                        {c.name}
                      </Link>
                    ) : (
                      <span className="font-medium text-foreground">{c.name}</span>
                    )}
                    <span className="block truncate text-sm text-muted-foreground">{c.email ?? c.phone ?? "—"}</span>
                    <span className="block text-sm text-muted-foreground">
                      {SOURCE_LABEL[c.source]} · Réservations : {c.bookingsCount}
                      {restricted ? null : ` · ${formatPrice(c.reservedCents ?? 0)}`}
                    </span>
                  </div>
                  {c.clientId != null && !restricted ? (
                    <Link
                      href={editHref(c)}
                      className={cn(editClass, "relative z-10 shrink-0")}
                      aria-label={`Modifier ${c.name}`}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                      Modifier
                    </Link>
                  ) : null}
                </div>
              )
            })}
      </div>

      {/* Ordinateur : le tableau, mêmes colonnes qu'avant. */}
      <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-sm text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Téléphone</th>
              <th className="px-4 py-3 text-center font-medium">Réservations</th>
              <th className="px-4 py-3 font-medium">Dernière</th>
              {restricted ? null : (
                <>
                  <th className="px-4 py-3 text-right font-medium">Montant réservé</th>
                  <th className="px-4 py-3 text-right font-medium">
                    <span className="sr-only">Modifier</span>
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={restricted ? 4 : 6}>{noMatch}</td>
              </tr>
            ) : (
              filtered.map((c) => {
                const href = detailHref(c)
                const open = () => {
                  if (href) router.push(href)
                }
                return (
                  <tr
                    key={c.key}
                    role={href ? "link" : undefined}
                    tabIndex={href ? 0 : undefined}
                    aria-label={href ? `Ouvrir la fiche de ${c.name}` : undefined}
                    onClick={open}
                    onKeyDown={(e) => {
                      if (href && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault()
                        open()
                      }
                    }}
                    className={
                      href
                        ? "cursor-pointer transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                        : "transition-colors"
                    }
                  >
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{c.name}</span>
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-sm text-muted-foreground">
                          {SOURCE_LABEL[c.source]}
                        </span>
                      </span>
                      <span className="block text-sm text-muted-foreground">{c.email ?? "—"}</span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          className="hover:text-foreground"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {c.phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-foreground">{c.bookingsCount}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.lastDate ? formatDateShort(c.lastDate) : "—"}
                    </td>
                    {restricted ? null : (
                      <>
                        <td className="px-4 py-3 text-right font-medium text-foreground">
                          {formatPrice(c.reservedCents ?? 0)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {c.clientId != null ? (
                            <Link
                              href={editHref(c)}
                              onClick={(e) => e.stopPropagation()}
                              className={editClass}
                              aria-label={`Modifier ${c.name}`}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                              Modifier
                            </Link>
                          ) : (
                            <span className="text-sm text-muted-foreground/60">—</span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">
        {filtered.length} client{filtered.length > 1 ? "s" : ""}
      </p>
    </div>
  )
}
