"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronRight, Loader2 } from "lucide-react"
import { answerFlowProposalAction, sendFlowSeasonOfferAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import type { FlowBrief } from "@/lib/flow/automation/run"
import { formatEuros } from "@/lib/flow/automation/rules"
import { cn } from "@/lib/utils"

const cardClass = "rounded-2xl border border-primary/40 bg-primary/5 p-4 sm:p-5"
const kickerClass = "text-sm font-semibold text-primary"

/**
 * Bloc Flow de l'écran Aujourd'hui (L130) : une proposition à la fois
 * (météo d'abord, puis relance), et l'offre de saison s'il y en a une.
 * Rien ne part sans un geste du pro ; le rendez-vous n'est jamais déplacé.
 */
export function AutomationBrief({ brief, settingsHref }: { brief: FlowBrief; settingsHref: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [serviceId, setServiceId] = useState<number | null>(brief.season?.services[0]?.id ?? null)
  const [discount, setDiscount] = useState("")

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, okText: string) =>
    start(async () => {
      const r = await fn()
      setNotice({ ok: r.ok, text: r.message ?? (r.ok ? okText : "Ce message n'est plus disponible.") })
      router.refresh()
    })

  const p = brief.proposal
  const s = brief.season

  return (
    <div className="flex flex-col gap-4">
      {notice ? (
        <p role="status" className={cn("text-base font-semibold", notice.ok ? "text-foreground" : "text-destructive")}>
          {notice.text}
        </p>
      ) : null}

      {p ? (
        <section aria-labelledby="flow-proposal" className={cardClass}>
          <p className={kickerClass}>{p.kind === "weather" ? "Flow · météo" : "Flow · relance"}</p>
          <h2 id="flow-proposal" className="mt-1 text-lg font-semibold text-foreground text-balance">
            {p.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{p.detail}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => answerFlowProposalAction(p.id, false), "C'est noté")}>
              {p.kind === "weather" ? "Non" : "Pas cette fois"}
            </button>
            <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => answerFlowProposalAction(p.id, true), "Message envoyé")}>
              {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {p.kind === "weather" ? "Oui" : "Envoyer"}
            </button>
          </div>
        </section>
      ) : null}

      {s ? (
        <section aria-labelledby="flow-season" className={cardClass}>
          <p className={kickerClass}>Flow · {s.label}</p>
          <h2 id="flow-season" className="mt-1 text-lg font-semibold text-foreground text-balance">
            {s.count > 1 ? `Proposer une offre à ${s.count} anciens clients ?` : "Proposer une offre à 1 ancien client ?"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {s.smsCount > 0
              ? `Par SMS quand c'est possible : jusqu'à ${s.smsCount} SMS offert${s.smsCount > 1 ? "s" : ""} utilisé${s.smsCount > 1 ? "s" : ""} (jamais vos SMS achetés). Sinon par e-mail.`
              : "Envoyée par e-mail, aucun SMS débité."}
          </p>
          <label className="mt-3 block text-sm text-muted-foreground" htmlFor="flow-season-service">
            Prestation
          </label>
          <select
            id="flow-season-service"
            className="mt-1 min-h-12 w-full rounded-xl border border-border bg-card px-3 text-base text-foreground"
            value={serviceId ?? ""}
            onChange={(e) => setServiceId(Number(e.target.value))}
          >
            {s.services.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {svc.name} — {formatEuros(svc.priceCents)}
              </option>
            ))}
          </select>
          <label className="mt-3 block text-sm text-muted-foreground" htmlFor="flow-season-discount">
            Remise en euros (facultatif)
          </label>
          <input
            id="flow-season-discount"
            inputMode="decimal"
            placeholder="Aucune"
            maxLength={9}
            className="mt-1 min-h-12 w-full rounded-xl border border-border bg-card px-3 text-base text-foreground"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
          <p className="mt-1 text-sm text-muted-foreground">Remise à appliquer vous-même à l&apos;encaissement.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} className={btnOutline} onClick={() => run(() => answerFlowProposalAction(s.id, false), "C'est noté")}>
              Pas cette année
            </button>
            <button
              type="button"
              disabled={pending || serviceId === null}
              className={btnPrimary}
              onClick={() => serviceId !== null && run(() => sendFlowSeasonOfferAction(s.id, serviceId, discount), "Offre envoyée")}
            >
              {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {s.count > 1 ? `Envoyer à ${s.count} clients` : "Envoyer"}
            </button>
          </div>
        </section>
      ) : null}

      {brief.sending > 0 ? (
        <p className="text-sm text-muted-foreground">
          {brief.sending > 1 ? `${brief.sending} messages en cours d'envoi.` : "1 message en cours d'envoi."}
        </p>
      ) : null}

      <Link href={settingsHref} className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-primary">
        Réglages de Flow
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  )
}
