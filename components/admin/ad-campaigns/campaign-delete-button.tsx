"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { deleteCampaignAction } from "@/app/admin/(dashboard)/campagnes/actions"

/** Supprime la campagne et ses mesures (après confirmation). Les réservations restent intactes. */
export function CampaignDeleteButton({ campaignId, backHref }: { campaignId: number; backHref: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      className="text-sm font-medium text-destructive hover:underline disabled:opacity-50"
      onClick={() => {
        if (!window.confirm("Supprimer cette campagne et ses mesures ? Vos réservations ne sont pas touchées.")) return
        startTransition(async () => {
          const res = await deleteCampaignAction(campaignId)
          if (res.ok) router.push(backHref)
          else window.alert(res.error)
        })
      }}
    >
      Supprimer la campagne
    </button>
  )
}
