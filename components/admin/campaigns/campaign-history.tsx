import { campaignSummary, type CampaignSummaryInput } from "@/lib/campaigns/core"
import { CancelCampaignButton } from "./cancel-campaign-button"

export type CampaignHistoryItem = CampaignSummaryInput & { id: number }

/** L90 — Historique des campagnes (une carte par campagne). */
export function CampaignHistory({ items, timeZone, canCancel }: { items: CampaignHistoryItem[]; timeZone: string; canCancel: boolean }) {
  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Aucune campagne pour le moment. Relancez vos clients qui ne sont pas revenus depuis quelques mois.
      </p>
    )
  }
  return (
    <ul className="space-y-2.5">
      {items.map((c) => {
        const s = campaignSummary(c, timeZone)
        return (
          <li key={c.id} className="rounded-xl border border-border bg-card p-3">
            <div className="flex flex-wrap justify-between gap-2">
              <b className="text-sm">{s.title}</b>
              <span className="text-sm text-muted-foreground">{s.status}</span>
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">{s.detail}</div>
            {s.cancellable && canCancel && <CancelCampaignButton campaignId={c.id} />}
          </li>
        )
      })}
    </ul>
  )
}
