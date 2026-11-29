"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import "leaflet/dist/leaflet.css"
import { ChevronRight, Maximize2, X } from "lucide-react"
import { btnOutline } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"

export type TourMapStop = {
  id: number
  /** Numéro dans l'ordre des horaires. */
  n: number
  /** Initiale du client (repli sans photo). */
  initial: string
  /** Photo « avant » de cette visite (route privée), sinon null. */
  photoUrl: string | null
  lat: number
  lng: number
  time: string
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function markerHtml(s: TourMapStop): string {
  const photo = s.photoUrl
    ? `<img src="${escapeHtml(s.photoUrl)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%">`
    : ""
  return `<span style="position:relative;display:flex;width:38px;height:38px;border-radius:50%;background:#171c28;color:#fff;align-items:center;justify-content:center;font:700 13px system-ui;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)">${photo}<span style="position:relative">${s.n} ${escapeHtml(s.initial)}</span></span>`
}

/**
 * L105 — carte OpenStreetMap des rendez-vous du jour (sans clé). Leaflet n'est chargé
 * que quand la carte approche de l'écran. Numéro + photo « avant » ou initiale.
 * « Voir la carte complète » l'agrandit en plein écran.
 */
export function TourMap({
  origin,
  stops,
  orderNote,
  originHref,
}: {
  origin: { lat: number; lng: number } | null
  stops: TourMapStop[]
  orderNote: string | null
  /** Point de départ absent : lien pour le renseigner. */
  originHref: string | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<{ invalidateSize: () => void; remove: () => void } | null>(null)
  const [full, setFull] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el) return
    let cancelled = false
    const load = async () => {
      const L = (await import("leaflet")).default
      if (cancelled || !box.current || map.current) return
      const m = L.map(box.current, { zoomControl: true, attributionControl: true })
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m)
      const points: [number, number][] = []
      if (origin) {
        L.circleMarker([origin.lat, origin.lng], { radius: 7, color: "#171c28", weight: 4, fillColor: "#fff", fillOpacity: 1 })
          .bindTooltip("Départ")
          .addTo(m)
        points.push([origin.lat, origin.lng])
      }
      for (const s of stops) {
        L.marker([s.lat, s.lng], {
          icon: L.divIcon({ html: markerHtml(s), className: "", iconSize: [38, 38], iconAnchor: [19, 19] }),
          title: `${s.n} · ${s.time}`,
        }).addTo(m)
        points.push([s.lat, s.lng])
      }
      if (points.length === 1) m.setView(points[0], 13)
      else m.fitBounds(points, { padding: [28, 28] })
      map.current = m
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          void load()
        }
      },
      { rootMargin: "200px" },
    )
    io.observe(el)
    return () => {
      cancelled = true
      io.disconnect()
      map.current?.remove()
      map.current = null
    }
  }, [origin, stops])

  useEffect(() => {
    const t = setTimeout(() => map.current?.invalidateSize(), 50)
    return () => clearTimeout(t)
  }, [full])

  return (
    <section aria-label="Carte de la tournée" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className={cn(full ? "fixed inset-0 z-50 flex flex-col bg-background p-3" : "relative")}>
        {full ? (
          <button type="button" onClick={() => setFull(false)} className={cn(btnOutline, "mb-2 self-end")}>
            <X className="size-5" aria-hidden="true" />
            Fermer la carte
          </button>
        ) : null}
        <div
          ref={box}
          role="img"
          aria-label={`Carte : ${stops.length} rendez-vous`}
          className={cn("z-0 w-full overflow-hidden rounded-xl bg-muted", full ? "flex-1" : "h-48 sm:h-60")}
        />
      </div>
      <button type="button" onClick={() => setFull(true)} className={cn(btnOutline, "mt-3 w-full")}>
        <Maximize2 className="size-5" aria-hidden="true" />
        Voir la carte complète
      </button>
      {orderNote ? <p className="mt-2 text-sm text-muted-foreground">{orderNote}</p> : null}
      {originHref ? (
        <Link href={originHref} className="mt-1 flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
          Renseigner mon point de départ
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </section>
  )
}

/** L105 — frais de déplacement déjà réglés (lecture seule), lien vers les réglages. */
export function TravelFees({ label, href }: { label: string; href: string }) {
  return (
    <section aria-labelledby="travel-fees-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="travel-fees-title" className="text-base font-semibold text-foreground">
        Vos déplacements
      </h2>
      <p className="text-sm text-muted-foreground">Prix au km et km offerts de vos réglages : {label}</p>
      <Link href={href} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        Modifier mes frais
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
