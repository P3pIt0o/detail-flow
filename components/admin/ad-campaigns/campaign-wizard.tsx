"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createCampaignAction } from "@/app/admin/(dashboard)/campagnes/actions"
import {
  CAMPAIGN_PHOTO_COUNT,
  adTextTemplates,
  chosenAdText,
  formatEuros,
  parseEurosToCents,
  parseZone,
  zoneLabel,
  type CampaignZone,
} from "@/lib/ad-campaigns/model"
import { withTenant } from "@/lib/tenant-link"
import { CampaignVisualPreview } from "./campaign-visual-preview"

type Service = { id: number; name: string; fromPriceCents: number }
type Photo = { id: number; url: string; alt: string }

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
const btnGhost =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-muted"
const input =
  "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"

/**
 * L100 — Préparer une campagne en 4 écrans : offre → zone → visuels → texte.
 * Rien n'est enregistré avant « Créer la campagne » ; tout est revérifié côté serveur.
 */
export function CampaignWizard({
  services,
  photos,
  defaultRadiusKm,
  defaultCenter,
  accent,
  tenant,
}: {
  services: Service[]
  photos: Photo[]
  defaultRadiusKm: number
  defaultCenter: string
  accent: string
  tenant: string | null
}) {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [serviceId, setServiceId] = useState<number | null>(services[0]?.id ?? null)
  const [margin, setMargin] = useState("")
  const [zoneMode, setZoneMode] = useState<"radius" | "communes">("radius")
  const [radiusKm, setRadiusKm] = useState(defaultRadiusKm ? String(defaultRadiusKm) : "")
  const [center, setCenter] = useState(defaultCenter)
  const [communes, setCommunes] = useState("")
  const [photoIds, setPhotoIds] = useState<number[]>([])
  const [savedText, setSavedText] = useState<{ basis: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const service = services.find((s) => s.id === serviceId) ?? null
  const zone: CampaignZone | null = useMemo(
    () => parseZone({ mode: zoneMode, radiusKm: Number(radiusKm), center, communes }),
    [zoneMode, radiusKm, center, communes],
  )
  const templates = service && zone ? adTextTemplates({ serviceName: service.name, fromPriceCents: service.fromPriceCents, zone }) : []
  const basis = `${serviceId}|${zone ? zoneLabel(zone) : ""}`
  const text = chosenAdText(savedText, basis, templates[0] ?? "")
  const setAdText = (value: string) => setSavedText({ basis, text: value })
  const marginCents = parseEurosToCents(margin)
  const firstPhoto = photos.find((p) => p.id === photoIds[0])

  const canNext =
    (step === 1 && service != null && marginCents != null && marginCents > 0) ||
    (step === 2 && zone != null) ||
    (step === 3 && photoIds.length === CAMPAIGN_PHOTO_COUNT)

  function togglePhoto(id: number) {
    setPhotoIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < CAMPAIGN_PHOTO_COUNT ? [...cur, id] : cur,
    )
  }

  function submit() {
    setError(null)
    startTransition(async () => {
      const res = await createCampaignAction({
        serviceId,
        margin,
        zone: { mode: zoneMode, radiusKm: Number(radiusKm), center, communes },
        photoIds,
        adText: text,
      })
      if (res.ok && res.id) router.push(withTenant(`/admin/campagnes/${res.id}`, tenant))
      else if (!res.ok) setError(res.error)
    })
  }

  const steps = (
    <div className="flex gap-1" aria-label={`Étape ${step} sur 4`}>
      {[1, 2, 3, 4].map((i) => (
        <i key={i} className={`h-1 flex-1 rounded ${i <= step ? "bg-primary" : "bg-muted"}`} />
      ))}
    </div>
  )

  const nav = (
    <div className="flex flex-wrap gap-2 pt-2">
      {step > 1 ? (
        <button type="button" className={btnGhost} onClick={() => setStep(step - 1)}>
          Retour
        </button>
      ) : null}
      {step < 4 ? (
        <button type="button" className={btn} disabled={!canNext} onClick={() => setStep(step + 1)}>
          Continuer
        </button>
      ) : (
        <button type="button" className={btn} disabled={pending || !text.trim()} onClick={submit}>
          {pending ? "Création…" : "Créer la campagne"}
        </button>
      )}
    </div>
  )

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      {steps}

      {step === 1 ? (
        <section className="flex max-w-md flex-col gap-3">
          <div>
            <h2 className="text-xl font-bold text-foreground">Votre offre d&apos;appel</h2>
            <p className="text-sm text-muted-foreground">Une prestation de votre catalogue.</p>
          </div>
          {services.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-3 text-sm">
              Aucune prestation visible avec un prix.{" "}
              <Link href={withTenant("/admin/prestations", tenant)} className="font-medium text-primary underline">
                Ajouter une prestation
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {services.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setServiceId(s.id)}
                    className={`w-full rounded-xl border bg-card p-3 text-left ${s.id === serviceId ? "border-2 border-primary" : "border-border"}`}
                  >
                    <b className="text-foreground">{s.name}</b>
                    <span className="block text-sm text-muted-foreground">dès {formatEuros(s.fromPriceCents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="text-sm text-muted-foreground">
            Ce qu&apos;une réservation vous rapporte (marge, en €)
            <input className={input} inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
          </label>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="flex max-w-md flex-col gap-3">
          <h2 className="text-xl font-bold text-foreground">Votre zone</h2>
          <div className="flex gap-2">
            <button type="button" className={zoneMode === "radius" ? btn : btnGhost} onClick={() => setZoneMode("radius")}>
              Rayon
            </button>
            <button type="button" className={zoneMode === "communes" ? btn : btnGhost} onClick={() => setZoneMode("communes")}>
              Communes
            </button>
          </div>
          {zoneMode === "radius" ? (
            <>
              <label className="text-sm text-muted-foreground">
                Rayon (km), repris de votre lieu d&apos;intervention
                <input className={input} inputMode="numeric" value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} />
              </label>
              <label className="text-sm text-muted-foreground">
                Autour de
                <input className={input} value={center} onChange={(e) => setCenter(e.target.value)} />
              </label>
            </>
          ) : (
            <label className="text-sm text-muted-foreground">
              Communes (séparées par des virgules)
              <input className={input} value={communes} onChange={(e) => setCommunes(e.target.value)} />
            </label>
          )}
        </section>
      ) : null}

      {step === 3 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold text-foreground">Choisissez {CAMPAIGN_PHOTO_COUNT} photos</h2>
          {photos.length < CAMPAIGN_PHOTO_COUNT ? (
            <p className="max-w-md rounded-xl border border-border bg-card p-3 text-sm">
              Il faut au moins {CAMPAIGN_PHOTO_COUNT} photos publiées dans votre galerie.{" "}
              <Link href={withTenant("/admin/parametres?tab=gallery", tenant)} className="font-medium text-primary underline">
                Ajouter des photos
              </Link>
            </p>
          ) : null}
          <div className="flex flex-col gap-6 lg:flex-row">
            <div className="grid max-w-[520px] grid-cols-3 content-start gap-1.5">
              {photos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePhoto(p.id)}
                  aria-pressed={photoIds.includes(p.id)}
                  className={`overflow-hidden rounded-lg ${photoIds.includes(p.id) ? "ring-2 ring-primary" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.alt} className="aspect-square w-full object-cover" />
                </button>
              ))}
            </div>
            {firstPhoto && service && zone ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-foreground">Aperçu généré</h3>
                <div className="flex gap-2">
                  <CampaignVisualPreview
                    photoUrl={firstPhoto.url}
                    title={service.name}
                    price={formatEuros(service.fromPriceCents)}
                    zone={zoneLabel(zone)}
                    accent={accent}
                    format="feed"
                    className="w-[180px]"
                  />
                  <CampaignVisualPreview
                    photoUrl={firstPhoto.url}
                    title={service.name}
                    price={formatEuros(service.fromPriceCents)}
                    zone={zoneLabel(zone)}
                    accent={accent}
                    format="story"
                    className="w-[126px]"
                  />
                </div>
              </div>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">4:5 (fil) et 9:16 (stories), aux couleurs de votre page.</p>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="flex max-w-md flex-col gap-2">
          <h2 className="text-xl font-bold text-foreground">Votre texte</h2>
          {templates.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setAdText(t)}
              className={`rounded-xl border bg-card p-3 text-left text-sm text-foreground ${t === text ? "border-2 border-primary" : "border-border"}`}
            >
              {t}
            </button>
          ))}
          <label className="text-sm text-muted-foreground">
            Texte modifiable
            <textarea className={input} rows={4} maxLength={600} value={text} onChange={(e) => setAdText(e.target.value)} />
          </label>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}

      {nav}
    </div>
  )
}
