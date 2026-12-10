"use client"

import { useState } from "react"
import { formatEuros } from "@/lib/flow/automation/rules"
import type { Earnings } from "@/lib/flow/earnings"
import { FlowSheet } from "./flow-ui"

const shortDate = (d: Date | string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d))
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** L156 — « Ce mois-ci, Flow vous a rapporté » : chiffres réels seulement ; sans réservation, aucun chiffre. */
export function EarningsBanner({ earnings }: { earnings: Earnings }) {
  const [open, setOpen] = useState(false)
  const box = "w-full rounded-2xl bg-primary p-5 text-left text-primary-foreground"
  if (earnings.count === 0) {
    return (
      <section className={box}>
        <p className="text-base font-semibold">Flow veille sur vos rendez-vous. Les réservations obtenues grâce à ses messages s&apos;afficheront ici.</p>
      </section>
    )
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={box} aria-haspopup="dialog">
        <span className="block text-sm font-semibold">Ce mois-ci, Flow vous a rapporté</span>
        <span className="block text-4xl font-bold tabular-nums">{formatEuros(earnings.cents)}</span>
        <span className="block text-sm">
          {plural(earnings.count, "rendez-vous obtenu", "rendez-vous obtenus")}, {plural(earnings.messages, "message envoyé", "messages envoyés")} à votre place.
        </span>
      </button>
      <FlowSheet open={open} onClose={() => setOpen(false)} label="Détail">
        <h2 className="pr-10 text-lg font-semibold text-foreground">Le détail du mois</h2>
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {earnings.details.map((d) => (
            <li key={d.bookingId} className="flex justify-between gap-3 py-2 text-sm text-foreground">
              <span className="min-w-0">
                <span className="block font-semibold">{d.client}</span>
                <span className="block text-muted-foreground">
                  {d.send} du {shortDate(d.sentAt)}, rendez-vous le {shortDate(d.bookingDate)}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{formatEuros(d.cents)}</span>
            </li>
          ))}
        </ul>
      </FlowSheet>
    </>
  )
}
