"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy } from "lucide-react"
import { markLaunchedAction } from "@/app/admin/(dashboard)/campagnes/actions"
import { META_SETTINGS, VISUAL_FORMATS } from "@/lib/ad-campaigns/model"
import { drawVisual, downloadBlob, type VisualContent } from "@/lib/ad-campaigns/visuals"

const btn =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
const btnGhost =
  "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted"
const card = "rounded-xl border border-border bg-card p-3"

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className={btnGhost}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        } catch {
          setDone(false)
        }
      }}
    >
      {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      {done ? "Copié" : "Copier"}
    </button>
  )
}

function Row({ n, title, value, children }: { n: number; title: string; value?: string; children?: React.ReactNode }) {
  return (
    <div className={card}>
      <h3 className="mb-1 text-sm font-semibold text-foreground">
        {n}. {title}
      </h3>
      {value != null ? (
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words text-sm text-foreground">{value}</p>
          <CopyButton value={value} />
        </div>
      ) : null}
      {children}
    </div>
  )
}

/**
 * L100 — Guide pas à pas pour le Gestionnaire de publicités Meta (aucun appel à
 * Meta). Les 6 visuels sont dessinés dans le navigateur puis téléchargés.
 */
export function CampaignLaunchGuide({
  campaignId,
  zone,
  adText,
  link,
  photoUrls,
  visual,
  launched,
}: {
  campaignId: number
  zone: string
  adText: string
  link: string
  photoUrls: string[]
  visual: VisualContent
  launched: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [downloading, setDownloading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function downloadAll() {
    setDownloading(true)
    setMessage(null)
    let failed = 0
    for (const [i, url] of photoUrls.entries()) {
      for (const f of VISUAL_FORMATS) {
        try {
          const blob = await drawVisual(url, f.width, f.height, visual)
          downloadBlob(blob, `campagne-${f.id}-${i + 1}.png`)
        } catch {
          failed++
        }
      }
    }
    setDownloading(false)
    if (failed) setMessage(`${failed} image(s) n'ont pas pu être créées sur cet appareil.`)
  }

  return (
    <section className="flex max-w-xl flex-col gap-2">
      <div>
        <h2 className="text-xl font-bold text-foreground">Lancer sur Meta</h2>
        <p className="text-sm text-muted-foreground">Dans le Gestionnaire de publicités Meta.</p>
      </div>
      <Row n={1} title="Objectif" value={META_SETTINGS.objective} />
      <Row n={2} title="Zone" value={zone} />
      <Row n={3} title="Budget quotidien fixe">
        {/* Aperçu validé : case « Votre montant en € ». Montant saisi dans Meta, rien n'est proposé (D8). */}
        <div
          aria-label="Votre montant en €, à saisir dans Meta"
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted-foreground"
        >
          Votre montant en €
        </div>
        <p className="mt-1 text-xs text-muted-foreground">À saisir dans Meta.</p>
      </Row>
      <Row n={4} title="Emplacements">
        <p className="text-sm text-foreground">{META_SETTINGS.placements}</p>
      </Row>
      <Row n={5} title="Visuels">
        <button type="button" className={btn} disabled={downloading} onClick={downloadAll}>
          {downloading ? "Préparation…" : "Télécharger les 6 images"}
        </button>
        {message ? <p className="mt-1 text-sm text-destructive">{message}</p> : null}
      </Row>
      <Row n={6} title="Texte" value={adText} />
      <Row n={7} title="Lien de destination" value={link} />
      {!launched ? (
        <button
          type="button"
          className={`${btn} mt-2 w-full`}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await markLaunchedAction(campaignId)
              if (res.ok) router.refresh()
              else setMessage(res.error)
            })
          }
        >
          J&apos;ai lancé ma campagne
        </button>
      ) : null}
    </section>
  )
}
