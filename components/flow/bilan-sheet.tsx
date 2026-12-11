"use client"

/**
 * L141 — Bilans de Flow : une carte sur la page Flow, puis une fenêtre (feuille du
 * bas sur mobile) qui montre UN bilan. Aucun montant n'est envoyé au serveur : la
 * clé du constat, la portée, l'empreinte vue et la confirmation suffisent.
 */
import Link from "next/link"
import { useEffect, useState, useTransition } from "react"
import { XIcon } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { formatDuration, formatPrice } from "@/lib/format"
import { withTenant } from "@/lib/tenant-link"
import { getFlowBilanPack } from "@/lib/flow/packs"
import type { BilansData, ShownPriceFinding } from "@/lib/flow/bilans/facts"
import { BILAN_KEYS, buildChange, pickBilan, simulateGainCents, type BilanKey, type ChangeScope } from "@/lib/flow/bilans/model"
import {
  applyBilanChangeAction,
  markBilanSeenAction,
  muteBilanAction,
  refuseFindingAction,
  undoBilanChangeAction,
} from "@/app/admin/(dashboard)/flow/bilan-actions"
import { flowCardClass } from "./flow-ui"

export type ShownChange = { id: number; serviceName: string; field: string }

type Run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, success?: string) => void

const link = "min-h-11 text-sm font-semibold text-primary"

function PriceCard({
  f,
  data,
  readOnly,
  pending,
  run,
  tenant,
}: {
  f: ShownPriceFinding
  data: BilansData
  readOnly: boolean
  pending: boolean
  run: Run
  tenant: string | null
}) {
  const pack = getFlowBilanPack()
  const [step, setStep] = useState<"idle" | "effect" | "confirm">("idle")
  const [scope, setScope] = useState<ChangeScope>("all")
  const change = f.change
  const service = change && "serviceId" in f ? data.services.find((s) => s.id === f.serviceId) : undefined
  const preview = service && change ? buildChange(service, change.field, change.delta, scope) : null
  const show = (v: number) => (change?.field === "price" ? formatPrice(v) : formatDuration(v))
  const scopes: Array<{ value: ChangeScope; label: string }> = [
    { value: "all", label: "Tous les gabarits" },
    ...(service && change
      ? service.tariffs
          .filter((t) => (change.field === "price" ? t.priceCents : t.durationMin) > 0)
          .map((t) => ({ value: t.vehicleTypeId as ChangeScope, label: `${t.name} seulement` }))
      : []),
  ]
  const label = !change ? "" : change.field === "price" ? `Appliquer +${pack.euros(change.delta)}` : "Mettre à jour la durée"
  const gain = service && change?.field === "price" ? simulateGainCents(data.visits, service.id, change.delta, scope, data.today) : null

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <p className="text-base text-foreground">{pack.price(f)}</p>
      {step === "effect" && gain != null && change ? (
        <p aria-live="polite" className="text-base font-semibold text-foreground">
          Avec +{pack.euros(change.delta)}, vous auriez gagné {pack.euros(gain)} de plus sur vos 30 derniers jours, à nombre de réservations égal.
        </p>
      ) : null}
      {step === "confirm" && change && preview ? (
        <div className="flex flex-col gap-2">
          <p className="font-bold text-foreground">{change.field === "price" ? "Appliquer la hausse ?" : "Appliquer la nouvelle durée ?"}</p>
          <fieldset className="flex flex-col">
            <legend className="text-sm text-muted-foreground">Sur quels tarifs ?</legend>
            {scopes.map((o) => (
              <label key={String(o.value)} className="flex min-h-11 items-center gap-2 text-base">
                <input type="radio" name={`scope-${f.key}`} checked={scope === o.value} onChange={() => setScope(o.value)} className="size-5 accent-primary" />
                {o.label}
              </label>
            ))}
          </fieldset>
          <ul className="text-base text-foreground">
            {preview.before.base != null && preview.after.base != null ? (
              <li>
                {change.field === "price" ? "Prix de base" : "Durée de base"} : {show(preview.before.base)} → {show(preview.after.base)}
              </li>
            ) : null}
            {preview.before.tariffs.map((t, i) => (
              <li key={t.vehicleTypeId}>
                {service?.tariffs.find((x) => x.vehicleTypeId === t.vehicleTypeId)?.name} : {show(t.value)} → {show(preview.after.tariffs[i].value)}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Les réservations déjà prises ne changent pas.</p>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => applyBilanChangeAction({ key: f.key, scope, fingerprint: f.fingerprint, confirmed: true }), "Changement appliqué.")}
            className={btnPrimary}
          >
            Confirmer
          </button>
          <button type="button" onClick={() => setStep("idle")} className={btnOutline}>
            Revenir
          </button>
        </div>
      ) : readOnly ? null : (
        <div className="flex flex-col gap-2">
          {gain ? (
            <button type="button" onClick={() => setStep("effect")} className={btnOutline}>
              Voir l&apos;effet
            </button>
          ) : null}
          {change ? (
            <button type="button" onClick={() => setStep("confirm")} className={btnPrimary}>
              {label}
            </button>
          ) : f.href && (f.kind === "region" || f.kind === "option") ? (
            <Link href={withTenant(f.href, tenant)} className={btnOutline}>
              {pack.priceCta[f.kind]}
            </Link>
          ) : null}
          <button type="button" disabled={pending} onClick={() => run(() => refuseFindingAction(f.key))} className={link}>
            Pas maintenant
          </button>
        </div>
      )}
    </li>
  )
}

export function FlowBilans({
  data,
  changes,
  tenant,
  readOnly = false,
  initialOpen = null,
}: {
  data: BilansData
  /** Changements de prix ou de durée encore annulables. */
  changes: ShownChange[]
  tenant: string | null
  /** Assistance super-admin : lecture seule. */
  readOnly?: boolean
  initialOpen?: BilanKey | null
}) {
  const pack = getFlowBilanPack()
  const [open, setOpen] = useState<BilanKey | null>(initialOpen)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const counts = {
    prices: data.prices.findings.length,
    booking_page: data.others.booking_page.length,
    reviews: data.others.reviews.length,
    agenda: data.others.agenda.length,
    followups: data.others.followups.length,
  }
  // « Mes prix » a son bouton permanent : la proposition en plus est le premier AUTRE bilan à voir.
  const proposed = pickBilan(data.state, { ...counts, prices: 0 }, new Date())

  // Une fenêtre ouverte compte comme un passage : le bilan n'est pas reproposé tout de suite.
  useEffect(() => {
    if (open && !readOnly) void markBilanSeenAction(open)
  }, [open, readOnly])

  function openBilan(k: BilanKey) {
    setMessage(null)
    setOpen(k)
  }

  const run: Run = (action, success) => {
    setMessage(null)
    start(async () => {
      const res = await action()
      if (!res.ok) return setMessage({ ok: false, text: res.error })
      if (success) setMessage({ ok: true, text: success })
    })
  }

  const cheer = pack.encouragement(data.encouragement)
  const simple = open && open !== "prices" ? data.others[open] : []

  return (
    <section aria-label="Bilans de Flow" className={`${flowCardClass} flex flex-col gap-2`}>
      <h2 className="text-base font-semibold text-foreground">{pack.titles.prices}</h2>
      <p className="text-sm text-muted-foreground">{pack.pricesIntro}</p>
      <button type="button" onClick={() => openBilan("prices")} className={btnPrimary}>
        {pack.pricesButton}
      </button>
      {proposed ? (
        <>
          <p className="text-sm text-muted-foreground">{pack.proposed(pack.titles[proposed])}</p>
          <button type="button" onClick={() => openBilan(proposed)} className={btnOutline}>
            {pack.open}
          </button>
        </>
      ) : null}

      <Dialog open={open !== null} onOpenChange={(o) => (o ? null : setOpen(null))}>
        {open ? (
          <DialogContent
            showCloseButton={false}
            className="top-auto bottom-0 left-0 flex max-h-[90dvh] max-w-full translate-x-0 translate-y-0 flex-col gap-3 overflow-y-auto rounded-b-none sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-lg font-bold">{pack.titles[open]}</DialogTitle>
              <DialogClose aria-label="Fermer" className="flex size-11 items-center justify-center rounded-full text-foreground">
                <XIcon className="size-5" aria-hidden="true" />
              </DialogClose>
            </div>

            {open === "prices" ? (
              <>
                {!data.ready ? (
                  <p className="text-sm text-muted-foreground">L&apos;application des changements est en cours d&apos;installation.</p>
                ) : null}
                <ul className="flex flex-col gap-3">
                  {data.prices.findings.map((f) => (
                    <PriceCard
                      key={`${f.key}|${f.fingerprint}`}
                      f={f}
                      data={data}
                      readOnly={readOnly}
                      pending={pending}
                      run={run}
                      tenant={tenant}
                    />
                  ))}
                </ul>
                {!data.prices.enough ? (
                  <p className="text-base text-foreground">{pack.notEnough}</p>
                ) : data.prices.findings.length === 0 ? (
                  <p className="text-base text-foreground">{pack.nothing}</p>
                ) : null}
                {changes.length > 0 ? (
                  <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <h3 className="text-base font-semibold">Changements appliqués</h3>
                    {changes.map((c) => (
                      <div key={c.id} className="flex flex-col gap-1">
                        <p className="text-base">
                          {c.serviceName} : {c.field === "price" ? "prix modifié" : "durée modifiée"}
                        </p>
                        {readOnly ? null : (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => run(() => undoBilanChangeAction(c.id), "Changement annulé.")}
                            className={btnOutline}
                          >
                            Annuler ce changement
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <ul className="flex flex-col gap-3">
                  {simple.map((f) => {
                    const t = pack.simple(f)
                    return (
                      <li key={`${f.key}-${f.weekday ?? ""}`} className="flex flex-col gap-2 rounded-xl border border-border p-3">
                        <p className="text-base text-foreground">{t.text}</p>
                        <Link href={withTenant(f.href, tenant)} className={btnPrimary}>
                          {t.cta}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
                {simple.length === 0 ? <p className="text-base text-foreground">{pack.nothing}</p> : null}
              </>
            )}

            {message ? (
              <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-foreground" : "text-sm text-destructive"}>
                {message.text}
              </p>
            ) : null}
            {cheer ? <p className="text-sm text-muted-foreground">{cheer}</p> : null}

            {readOnly ? null : (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => muteBilanAction(open, true), "Ce bilan ne vous sera plus proposé. Vous pouvez le réactiver ci-dessous.")}
                className={`${link} self-start underline`}
              >
                Ne plus me proposer ce bilan
              </button>
            )}

            {readOnly ? null : (
              <details className="border-t border-border">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Choisir les bilans proposés</summary>
                {BILAN_KEYS.map((k) => (
                  <label key={k} className="flex min-h-11 items-center justify-between gap-3 text-base">
                    {pack.titles[k]}
                    <input
                      type="checkbox"
                      checked={!data.state.muted.includes(k)}
                      disabled={pending}
                      onChange={(e) => {
                        const muted = !e.target.checked
                        run(() => muteBilanAction(k, muted))
                      }}
                      className="size-6 accent-primary"
                    />
                  </label>
                ))}
              </details>
            )}
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  )
}
