"use client"

/**
 * L160 — vignettes Avant / Après et galerie plein écran (glissement, flèches, Échap).
 * Les URL pointent vers la route admin vérifiée ; aucune URL publique.
 */

import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { swipeStep, type VisitPhotoKind } from "@/lib/visits/rules"

export type GalleryPhoto = { kind: VisitPhotoKind; url: string }

const LABEL: Record<VisitPhotoKind, string> = { before: "Avant", after: "Après" }
const control = "absolute flex size-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"

export function VisitPhotoGallery({ photos }: { photos: GalleryPhoto[] }) {
  // « Avant » toujours en premier.
  const list = [...photos.filter((p) => p.kind === "before"), ...photos.filter((p) => p.kind === "after")]
  const [index, setIndex] = useState<number | null>(null)
  const startX = useRef<number | null>(null)
  const count = list.length
  const active = index === null ? null : list[index]
  const move = (step: number) => setIndex((i) => (i === null ? i : (i + step + count) % count))

  useEffect(() => {
    if (index === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndex(null)
      if (e.key === "ArrowRight") setIndex((i) => (i === null ? i : (i + 1) % count))
      if (e.key === "ArrowLeft") setIndex((i) => (i === null ? i : (i - 1 + count) % count))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [index, count])

  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {list.map((p, i) => (
          <li key={p.url}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="relative block size-16 overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Agrandir la photo ${LABEL[p.kind].toLowerCase()}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par une route vérifiée */}
              <img src={p.url} alt={`Photo ${LABEL[p.kind].toLowerCase()}`} loading="lazy" decoding="async" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/60 text-xs text-white">{LABEL[p.kind]}</span>
            </button>
          </li>
        ))}
      </ul>

      {active && index !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo ${LABEL[active.kind].toLowerCase()}`}
          className="fixed inset-0 z-[60] flex touch-pan-y items-center justify-center bg-black/95"
          onClick={() => setIndex(null)}
          onTouchStart={(e) => {
            startX.current = e.touches[0]?.clientX ?? null
          }}
          onTouchEnd={(e) => {
            const from = startX.current
            startX.current = null
            const step = from === null ? 0 : swipeStep((e.changedTouches[0]?.clientX ?? from) - from)
            if (step) {
              e.preventDefault()
              move(step)
            }
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par une route vérifiée */}
          <img
            src={active.url}
            alt={`Photo ${LABEL[active.kind].toLowerCase()}`}
            className="max-h-[85vh] max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <p className="absolute left-4 top-4 text-sm font-medium text-white">
            {LABEL[active.kind]} · {index + 1} / {count}
          </p>
          <button type="button" onClick={() => setIndex(null)} aria-label="Fermer" className={`${control} right-3 top-3`}>
            <X className="size-5" aria-hidden="true" />
          </button>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  move(-1)
                }}
                aria-label="Photo précédente"
                className={`${control} bottom-4 left-4`}
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  move(1)
                }}
                aria-label="Photo suivante"
                className={`${control} bottom-4 right-4`}
              >
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
