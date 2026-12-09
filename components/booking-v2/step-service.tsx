"use client"

import { useState } from "react"
import { Check, Clock } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatDuration } from "@/lib/format"
import { ServiceHighlightBadge } from "@/components/service-highlight-badge"
import { formatPriceCompact, serviceKind, servicePriceRange, type ServiceKind } from "@/lib/booking/v2"
import type { PriceMap, ServiceRow, VehicleRow } from "@/components/booking/shared"

type Props = {
  services: ServiceRow[]
  vehicleTypes: VehicleRow[]
  priceMap: PriceMap
  selectedId: number | null
  onSelect: (serviceId: number) => void
  /** L159 : regroupement Intérieur / Extérieur (thème Cleanyzer uniquement). */
  groupByKind?: boolean
}

// Descriptions factuelles (contenu réel des formules), sans promesse ni chiffre.
const KIND_LABELS: Record<ServiceKind, { title: string; hint: string }> = {
  interieur: { title: "Intérieur", hint: "Habitacle, sièges, tapis, plastiques, vitres intérieures" },
  exterieur: { title: "Extérieur", hint: "Carrosserie, jantes, vitres extérieures" },
}

export function StepService({ services, vehicleTypes, priceMap, selectedId, onSelect, groupByKind = false }: Props) {
  // L159 (Cleanyzer) : 2 grandes cases Intérieur / Extérieur, puis les formules de la case choisie.
  const selectedKind = serviceKind(services.find((s) => s.id === selectedId) ?? {})
  const [kind, setKind] = useState<ServiceKind | null>(selectedKind)
  if (groupByKind && services.length > 0) {
    const kinds = (["interieur", "exterieur"] as const).filter((k) => services.some((s) => serviceKind(s) === k))
    return (
      <div>
        <div role="group" aria-label="Type de nettoyage" className="mb-4 grid grid-cols-2 gap-2.5">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "flex min-h-24 flex-col items-center justify-center rounded-2xl border p-4 text-center transition-colors",
                kind === k ? "border-primary bg-muted" : "border-border bg-card hover:border-primary/50",
              )}
            >
              <span className="text-lg font-bold text-foreground">{KIND_LABELS[k].title}</span>
              <span className="mt-1 text-xs text-muted-foreground">{KIND_LABELS[k].hint}</span>
            </button>
          ))}
        </div>
        {kind && (
          <StepService
            services={services.filter((s) => serviceKind(s) === kind)}
            vehicleTypes={vehicleTypes}
            priceMap={priceMap}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        )}
      </div>
    )
  }
  if (services.length === 0) {
    return (
      <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
        Aucune prestation n&apos;est proposée à la réservation en ligne pour le moment.
      </p>
    )
  }

  return (
    <ul className="flex flex-col gap-2.5">
      {services.map((s) => {
        const selected = selectedId === s.id
        const range = servicePriceRange(s, vehicleTypes, services, priceMap)
        const price =
          range.minCents === range.maxCents
            ? formatPriceCompact(range.minCents)
            : `dès ${formatPriceCompact(range.minCents)}`
        const duration = formatDuration(range.minDuration)
        return (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onSelect(s.id)}
              aria-pressed={selected}
              className={cn(
                "flex w-full flex-col rounded-2xl border p-4 text-left transition-colors",
                selected ? "border-primary bg-muted" : "border-border bg-card hover:border-primary/50",
              )}
            >
              <span className="flex w-full items-start justify-between gap-2.5">
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-[15px] font-bold text-foreground">{s.name}</span>
                  <ServiceHighlightBadge kind={s.highlightKind} label={s.highlightLabel} />
                </span>
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                    selected ? "border-primary bg-primary text-primary-foreground" : "border-border",
                  )}
                  aria-hidden="true"
                >
                  {selected && <Check className="size-3" strokeWidth={3} />}
                </span>
              </span>
              {s.description?.trim() && (
                <span className="mt-1.5 whitespace-pre-line text-pretty text-[13px] leading-relaxed text-muted-foreground">
                  {s.description}
                </span>
              )}
              <span className="mt-2.5 flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {duration}
                </span>
                <span className="text-[15px] font-bold text-foreground">{price}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
