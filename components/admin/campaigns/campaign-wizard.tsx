"use client"

import { useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  CAMPAIGN_HOURLY_LIMIT,
  DEFAULT_TEMPLATES,
  SEGMENT_LABELS,
  SMS_END_HOUR,
  SMS_START_HOUR,
  channelForContinue,
  estimatedSendLabel,
  personalize,
  smsSegmentCount,
  type CampaignChannel,
  type CampaignSegment,
} from "@/lib/campaigns/core"
import { createCampaignAction, previewCampaignAction } from "@/app/admin/(dashboard)/clients/campagnes/actions"
import type { PreviewResult } from "@/lib/campaigns/engine"

type Props = {
  services: { id: number; name: string }[]
  smsAllowed: boolean
  historyHref: string
  smsSettingsHref: string
  /** Plafond horaire des e-mails réellement appliqué (calculé par le serveur). */
  emailHourlyLimit: number
}

const SEGMENT_ORDER: CampaignSegment[] = ["inactive_3m", "inactive_6m", "inactive_12m", "service", "all"]
const EXAMPLE_NAME = "Camille"

function Choice({ selected, onClick, children, disabled }: { selected: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`w-full rounded-xl border bg-card p-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
        selected ? "border-primary font-semibold ring-2 ring-primary/25" : "border-border hover:border-primary/50"
      }`}
    >
      {children}
    </button>
  )
}

function Steps({ step }: { step: number }) {
  return (
    <div className="my-3 flex gap-1.5" aria-label={`Étape ${step} sur 3`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-border"}`} />
      ))}
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2 py-0.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <b>{value}</b>
    </div>
  )
}

export function CampaignWizard({ services, smsAllowed, historyHref, smsSettingsHref, emailHourlyLimit }: Props) {
  const [step, setStep] = useState(1)
  const [segment, setSegment] = useState<CampaignSegment>("inactive_6m")
  const [serviceId, setServiceId] = useState<string>(services[0] ? String(services[0].id) : "")
  const [channel, setChannel] = useState<CampaignChannel>("email")
  const [subject, setSubject] = useState(DEFAULT_TEMPLATES.email.subject)
  const [body, setBody] = useState(DEFAULT_TEMPLATES.email.body)
  const [sendMode, setSendMode] = useState<"now" | "later">("now")
  const [scheduledLocal, setScheduledLocal] = useState("")
  const [smsConsent, setSmsConsent] = useState(false)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  // Destinataires de l'autre canal (étape 1) : un fichier sans e-mail reste joignable par SMS.
  const [otherCount, setOtherCount] = useState<number | null>(null)
  const [error, setError] = useState<{ message: string; missingCredits?: number } | null>(null)
  const [done, setDone] = useState<{ recipients: number; scheduled: boolean } | null>(null)
  const [pending, startTransition] = useTransition()

  const draft = { segment, serviceId, channel, subject, body, sendMode, scheduledLocal, smsConsent: channel === "sms" && smsConsent }

  // Nombre de destinataires recalculé côté serveur quand le public ou le canal change.
  useEffect(() => {
    if (step === 2) return
    let cancelled = false
    startTransition(async () => {
      // Étape 1 : le comptage ne doit pas échouer sur un message en cours d'écriture.
      const counted = step === 1 ? { ...draft, ...DEFAULT_TEMPLATES[channel] } : draft
      const r = await previewCampaignAction({ ...counted, sendMode: "now" })
      if (!cancelled) setPreview(r)
      if (step !== 1 || !smsAllowed) return
      const other: CampaignChannel = channel === "email" ? "sms" : "email"
      const o = await previewCampaignAction({ ...draft, ...DEFAULT_TEMPLATES[other], channel: other, sendMode: "now" })
      if (!cancelled) setOtherCount(o.ok ? o.recipients : null)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segment, serviceId, channel, step])

  function switchChannel(next: CampaignChannel) {
    if (next === channel) return
    // Le modèle suit le canal tant que le texte n'a pas été modifié.
    if (body === DEFAULT_TEMPLATES[channel].body) setBody(DEFAULT_TEMPLATES[next].body)
    setChannel(next)
    setError(null)
  }

  function submit() {
    setError(null)
    startTransition(async () => {
      const r = await createCampaignAction(draft)
      if (r.ok) setDone({ recipients: r.recipients, scheduled: r.scheduled })
      else setError({ message: r.error, missingCredits: r.missingCredits })
    })
  }

  const count = preview?.ok ? preview.recipients : null
  const smsExample = channel === "sms" && preview?.ok ? preview.example : null
  const nextChannel = channelForContinue(channel, count, otherCount)
  const hourlyLimit = channel === "email" ? emailHourlyLimit : CAMPAIGN_HOURLY_LIMIT

  if (done) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Campagne enregistrée</h1>
        <p className="rounded-xl border border-border bg-card p-4 text-sm">
          {done.scheduled
            ? `La campagne partira à la date choisie, vers ${done.recipients} client${done.recipients > 1 ? "s" : ""}${channel === "sms" ? " (les SMS partent entre 8 h et 20 h, hors dimanche)" : ""}.`
            : channel === "sms"
              ? `Envoi enregistré vers ${done.recipients} client${done.recipients > 1 ? "s" : ""} : les SMS partent entre 8 h et 20 h, hors dimanche, ${hourlyLimit} par heure maximum.`
              : `Envoi enregistré vers ${done.recipients} client${done.recipients > 1 ? "s" : ""} : les messages partent progressivement, ${hourlyLimit} par heure maximum.`}
        </p>
        <Link href={historyHref} className={buttonVariants({ className: "w-full" })}>
          Voir l&apos;historique
        </Link>
      </div>
    )
  }

  return (
    <div>
      {step === 1 && (
        <section>
          <h1 className="text-2xl font-semibold">À qui ?</h1>
          <Steps step={1} />
          <div className="space-y-2">
            {SEGMENT_ORDER.map((s) => (
              <Choice key={s} selected={segment === s} onClick={() => setSegment(s)} disabled={s === "service" && services.length === 0}>
                {SEGMENT_LABELS[s]}
              </Choice>
            ))}
          </div>
          {segment === "service" && (
            <div className="mt-3 space-y-1">
              <Label htmlFor="campaign-service">Prestation</Label>
              <select
                id="campaign-service"
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p className="mt-3 rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground" aria-live="polite">
            {preview && !preview.ok ? (
              preview.error
            ) : count === null ? (
              "Calcul des destinataires…"
            ) : (
              <>
                {count} destinataire{count > 1 ? "s" : ""} par {channel === "sms" ? "SMS" : "e-mail"}
                {smsAllowed && otherCount !== null ? ` · ${otherCount} par ${channel === "sms" ? "e-mail" : "SMS"}` : ""}
                .
                <br />
                Désinscrits (campagnes ou relances Flow) exclus.
                {preview?.ok && preview.excludedUnsubscribed > 0 ? ` (${preview.excludedUnsubscribed})` : ""}
                <br />
                Seuls les clients ayant déjà réservé sont contactés.
              </>
            )}
          </p>
          <Button
            className="mt-4 w-full"
            onClick={() => {
              if (!nextChannel) return
              switchChannel(nextChannel)
              setStep(2)
            }}
            disabled={!nextChannel || pending}
          >
            Continuer
          </Button>
        </section>
      )}

      {step === 2 && (
        <section>
          <h1 className="text-2xl font-semibold">Quoi ?</h1>
          <Steps step={2} />
          <div className="grid grid-cols-2 gap-2">
            <Choice selected={channel === "email"} onClick={() => switchChannel("email")}>
              E-mail
            </Choice>
            <Choice selected={channel === "sms"} onClick={() => switchChannel("sms")} disabled={!smsAllowed}>
              SMS
            </Choice>
          </div>
          {!smsAllowed && <p className="mt-1 text-xs text-muted-foreground">Les SMS ne sont pas inclus dans votre offre.</p>}
          {channel === "email" && (
            <div className="mt-3 space-y-1">
              <Label htmlFor="campaign-subject">Objet</Label>
              <Input id="campaign-subject" value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} />
            </div>
          )}
          <div className="mt-3 space-y-1">
            <Label htmlFor="campaign-body">Message</Label>
            <Textarea
              id="campaign-body"
              rows={channel === "sms" ? 4 : 7}
              value={body}
              maxLength={channel === "sms" ? 480 : 3000}
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">« {"{prénom}"} » est remplacé par le prénom de chaque client.</p>
          </div>
          <div className="mt-3 rounded-xl border border-border bg-card p-3 text-sm">
            <div className="mb-1 text-xs text-muted-foreground">Aperçu (exemple)</div>
            <p className="whitespace-pre-line">{personalize(body, EXAMPLE_NAME)}</p>
            {channel === "email" ? (
              <>
                <span className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Réserver</span>
                <div className="mt-2 text-xs text-muted-foreground underline">Se désinscrire</div>
              </>
            ) : (
              <div className="mt-2 text-xs text-muted-foreground">
                Réserver : lien personnel
                <br />
                Se désinscrire : lien personnel
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Le lien de désinscription est ajouté automatiquement et ne peut pas être retiré.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setStep(1)}>
              Retour
            </Button>
            <Button onClick={() => setStep(3)} disabled={!body.trim() || (channel === "email" && !subject.trim())}>
              Continuer
            </Button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section>
          <h1 className="text-2xl font-semibold">Quand ?</h1>
          <Steps step={3} />
          <div className="space-y-2">
            <Choice selected={sendMode === "now"} onClick={() => setSendMode("now")}>
              Maintenant
            </Choice>
            <Choice selected={sendMode === "later"} onClick={() => setSendMode("later")}>
              À une date
            </Choice>
          </div>
          {sendMode === "later" && (
            <div className="mt-3 space-y-1">
              <Label htmlFor="campaign-date">Date et heure</Label>
              <Input id="campaign-date" type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} />
            </div>
          )}
          <div className="mt-3 rounded-xl border border-border bg-card p-3">
            <Row label="Destinataires" value={count ?? "…"} />
            <Row label="Canal" value={channel === "sms" ? "SMS" : "E-mail"} />
            {count ? <Row label="Durée estimée" value={estimatedSendLabel(count, channel, hourlyLimit)} /> : null}
            {channel === "sms" && preview?.ok && (
              <>
                <Row label="Crédits nécessaires" value={preview.creditsNeeded} />
                <Row label="Votre solde" value={preview.balance ?? 0} />
              </>
            )}
          </div>
          {smsExample && (
            <p className="mt-2 text-xs text-muted-foreground">
              Un SMS fait {smsSegmentCount(smsExample)} crédit{smsSegmentCount(smsExample) > 1 ? "s" : ""} (liens de réservation et de désinscription compris).
            </p>
          )}
          <p className="mt-3 rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
            {hourlyLimit} messages par heure maximum. L&apos;envoi peut durer plus longtemps que prévu.
            {channel === "sms" ? ` SMS envoyés de ${SMS_START_HOUR} h à ${SMS_END_HOUR} h, jamais le dimanche.` : ""}
          </p>
          {channel === "sms" && (
            <label className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-card p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={smsConsent}
                onChange={(e) => setSmsConsent(e.target.checked)}
              />
              <span>Je confirme que ces clients ont accepté de recevoir mes messages.</span>
            </label>
          )}
          {error && (
            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
              {error.message}
            </div>
          )}
          {error?.missingCredits ? (
            <div className="mt-3 grid gap-2">
              <Link href={smsSettingsHref} className={buttonVariants()}>
                Acheter des SMS
              </Link>
              <Button
                variant="outline"
                onClick={() => {
                  switchChannel("email")
                  setStep(2)
                }}
              >
                Passer par e-mail
              </Button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setStep(2)} disabled={pending}>
                Retour
              </Button>
              <Button onClick={submit} disabled={pending || !count || (sendMode === "later" && !scheduledLocal) || (channel === "sms" && !smsConsent)}>
                {pending ? "Envoi…" : sendMode === "later" ? "Programmer" : "Envoyer la campagne"}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
