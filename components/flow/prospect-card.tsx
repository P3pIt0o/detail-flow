"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, ExternalLink, Mail, Phone } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import type { ProspectView } from "@/lib/flow/angles"
import type { ProspectStatus } from "@/lib/flow/prospects"
import { markProspectAction } from "@/app/admin/(dashboard)/flow/prospects/actions"
import { FlowSheet } from "./flow-ui"

/**
 * L126 — Un prospect : ligne de la liste (nom, ville, distance, téléphone, site)
 * et fiche (pourquoi lui, quoi lui proposer, message par canal, suivi).
 * Rien n'est envoyé par Flow : copier, ouvrir sa messagerie ou LinkedIn.
 */

const STATUS_LABELS: Record<string, string> = {
  NEW: "Nouveau",
  CONTACTED: "Contacté",
  APPOINTMENT_BOOKED: "Rendez-vous pris",
  CLIENT: "Client",
  LOST: "Perdu",
}

const FINAL: { status: ProspectStatus; label: string }[] = [
  { status: "APPOINTMENT_BOOKED", label: "Rendez-vous pris" },
  { status: "CLIENT", label: "Client" },
  { status: "LOST", label: "Perdu" },
]

type Channel = "visit" | "phone" | "email" | "linkedin"
const CHANNELS: { key: Channel; label: string }[] = [
  { key: "visit", label: "Visite" },
  { key: "phone", label: "Téléphone" },
  { key: "email", label: "E-mail" },
  { key: "linkedin", label: "LinkedIn" },
]

const km = (d: number | null) => (d == null ? null : `${d.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`)
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button type="button" onClick={copy} className={cn(btnOutline, className)} aria-live="polite">
      {copied ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
      {copied ? "Copié" : "Copier le message"}
    </button>
  )
}

function StatusTag({ p }: { p: ProspectView }) {
  if (p.due) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">À relancer</span>
  return (
    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">{STATUS_LABELS[p.status] ?? p.status}</span>
  )
}

export function ProspectCard({ prospect: p, tenant }: { prospect: ProspectView; tenant: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [channel, setChannel] = useState<Channel>("visit")
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  function mark(status: ProspectStatus) {
    start(async () => {
      const r = await markProspectAction(p.id, status)
      setFeedback(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error })
      if (r.ok) router.refresh()
    })
  }

  const m = p.messages
  const text = !m ? null : channel === "email" ? `${m.email.subject}\n\n${m.email.body}` : channel === "linkedin" ? m.linkedin.text : m[channel]
  const meta = [p.city, km(p.distanceKm)].filter(Boolean).join(" · ")

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left hover:bg-muted/40"
      >
        <span className="flex items-start justify-between gap-2">
          <b className="text-base text-foreground">{p.name}</b>
          <StatusTag p={p} />
        </span>
        {meta ? <span className="text-sm text-muted-foreground">{meta}</span> : null}
        <span className="text-sm text-muted-foreground">
          {[p.phone, p.website ? host(p.website) : "pas de site"].filter(Boolean).join(" · ")}
        </span>
      </button>

      <FlowSheet open={open} onClose={() => setOpen(false)} label={p.name}>
        <div className="flex flex-col gap-4">
          <header className="pr-10">
            <h3 className="text-lg font-bold text-foreground">{p.name}</h3>
            <p className="text-sm text-muted-foreground">{[meta, p.phone].filter(Boolean).join(" · ")}</p>
            {p.website ? (
              <a href={p.website} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary">
                {host(p.website)}
              </a>
            ) : null}
          </header>

          {p.angle ? (
            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-background/60 p-4">
              <b className="text-foreground">Pourquoi lui</b>
              <p className="text-sm text-foreground">{p.angle.why}</p>
              <b className="text-foreground">Quoi lui proposer</b>
              {p.angle.formula ? (
                <p className="text-sm text-foreground">{p.angle.formula}</p>
              ) : (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  {p.angle.missing}{" "}
                  <a href={withTenant("/admin/prestations", tenant)} className="font-semibold underline">
                    Ajouter
                  </a>
                </p>
              )}
              {p.angle.bonus ? <p className="text-sm text-muted-foreground">{p.angle.bonus}</p> : null}
            </section>
          ) : null}

          {m && text ? (
            <section className="flex flex-col gap-2">
              <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Canal">
                {CHANNELS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    role="tab"
                    aria-selected={channel === c.key}
                    onClick={() => setChannel(c.key)}
                    className={cn(
                      "min-h-11 rounded-xl border border-border text-sm font-semibold",
                      channel === c.key ? "bg-foreground text-background" : "bg-card text-foreground",
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <p className="whitespace-pre-line rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground">{text}</p>
              {channel === "email" ? (
                <a href={m.email.href} className={btnPrimary}>
                  <Mail className="size-5" aria-hidden="true" />
                  Écrire l&apos;e-mail
                </a>
              ) : channel === "linkedin" ? (
                <div className="grid grid-cols-2 gap-2">
                  <CopyButton text={m.linkedin.text} />
                  <a href={m.linkedin.href} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
                    <ExternalLink className="size-5" aria-hidden="true" />
                    Ouvrir LinkedIn
                  </a>
                </div>
              ) : (
                <CopyButton text={text} />
              )}
              <p className="text-xs text-muted-foreground">Rien n&apos;est envoyé sans vous.</p>
            </section>
          ) : null}

          <div className="h-px bg-border" />
          <div className="grid grid-cols-2 gap-2">
            {p.phone ? (
              <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`} className={btnOutline}>
                <Phone className="size-5" aria-hidden="true" />
                Appeler
              </a>
            ) : (
              <span />
            )}
            <button type="button" disabled={pending} onClick={() => mark("CONTACTED")} className={btnPrimary}>
              Contacté
            </button>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {FINAL.map((f) => (
              <button
                key={f.status}
                type="button"
                disabled={pending}
                onClick={() => mark(f.status)}
                className="min-h-11 rounded-full border border-border px-4 text-sm font-semibold text-foreground"
              >
                {f.label}
              </button>
            ))}
          </div>
          {feedback ? (
            <p role="status" className={cn("text-center text-sm font-semibold", feedback.ok ? "text-green-700" : "text-destructive")}>
              {feedback.text}
            </p>
          ) : null}
        </div>
      </FlowSheet>
    </>
  )
}
