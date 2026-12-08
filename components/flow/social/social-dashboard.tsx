"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { Switch } from "@/components/ui/switch"
import { useConfirm } from "@/components/ui/confirm-dialog"
import {
  cancelSocialPostAction,
  disconnectSocialAction,
  retrySocialPostAction,
  setAutoPublishAction,
} from "@/app/admin/(dashboard)/flow/instagram/actions"
import { STATUS_LABELS, type PostStatus } from "@/lib/flow/social/messages"

export type DashboardPost = {
  id: number
  status: PostStatus
  when: string
  title: string
  errorMessage: string | null
  /** Faux pour une issue inconnue (« Vérifiez sur Instagram ») : pas de renvoi, anti-doublon. */
  canRetry: boolean
  /** Échec dû à la connexion (« Reconnectez votre compte ») : bouton « Reconnecter ». */
  needsReconnect: boolean
}

const BADGE: Record<PostStatus, string> = {
  scheduled: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  publishing: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  published: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  failed: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  cancelled: "bg-muted text-muted-foreground",
}

/** L127 — suivi des publications et réglage « Publier sans me demander ». */
export function SocialDashboard({
  username,
  autoPublish,
  posts,
  newHref,
  reconnectHref,
  notice,
}: {
  username: string
  autoPublish: boolean
  posts: DashboardPost[]
  newHref: string
  reconnectHref: string
  notice: string | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [auto, setAuto] = useState(autoPublish)
  const [error, setError] = useState<string | null>(null)
  const [ask, confirmDialog] = useConfirm()

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null)
    start(async () => {
      const res = await fn()
      if (!res.ok) setError(res.error ?? "Action impossible. Réessayez.")
      router.refresh()
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 pb-24 md:pb-0">
      <h1 className="text-2xl font-bold text-foreground">Instagram</h1>
      <p className="text-sm text-muted-foreground">Connecté : @{username}</p>
      {notice && <p className="rounded-xl bg-green-100 p-3 text-sm text-green-800 dark:bg-green-950 dark:text-green-200">{notice}</p>}
      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {posts.map((p) => (
        <div key={p.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
          <span className={`self-start rounded-full px-2.5 py-0.5 text-xs font-bold ${BADGE[p.status]}`}>
            {STATUS_LABELS[p.status]}
          </span>
          <p className="text-sm text-foreground">
            {p.title} · {p.when}
          </p>
          {p.errorMessage && <p className="text-sm text-muted-foreground">{p.errorMessage}</p>}
          {p.status === "scheduled" && (
            <button
              type="button"
              disabled={pending}
              onClick={async () => {
                const ok = await ask({
                  title: "Annuler cette publication ?",
                  description: "Elle ne sera pas publiée sur Instagram.",
                  confirmLabel: "Oui, annuler la publication",
                })
                if (ok) run(() => cancelSocialPostAction(p.id))
              }}
              className="min-h-[48px] rounded-xl border border-border font-semibold text-foreground disabled:opacity-50"
            >
              Annuler
            </button>
          )}
          {p.status === "failed" && p.needsReconnect && (
            <a
              href={reconnectHref}
              className="flex min-h-[48px] items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground"
            >
              Reconnecter
            </a>
          )}
          {p.status === "failed" && p.canRetry && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => retrySocialPostAction(p.id))}
              className="min-h-[48px] rounded-xl border border-border font-semibold text-foreground disabled:opacity-50"
            >
              Réessayer
            </button>
          )}
        </div>
      ))}

      <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <span>
          <b className="text-foreground">Publier sans me demander</b>
          <span className="block text-sm text-muted-foreground">Les photos choisies partent au créneau du soir.</span>
        </span>
        <Switch
          checked={auto}
          disabled={pending}
          onCheckedChange={(v: boolean) => {
            setAuto(v)
            run(() => setAutoPublishAction(v))
          }}
        />
      </label>

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {/* Reconnexion : refait la connexion et remplace le jeton du compte de CETTE entreprise. */}
        <a href={reconnectHref} className="text-sm text-muted-foreground underline">
          Reconnecter Instagram
        </a>
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            const ok = await ask({
              title: "Déconnecter Instagram ?",
              description: "Les publications programmées seront annulées.",
              confirmLabel: "Déconnecter",
            })
            if (ok) run(() => disconnectSocialAction())
          }}
          className="text-sm text-muted-foreground underline"
        >
          Déconnecter Instagram
        </button>
      </div>

      <div className="fixed inset-x-0 bottom-16 z-20 px-4 pb-3 md:static md:p-0">
        <Link
          href={newHref}
          className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
        >
          Nouvelle publication
        </Link>
      </div>
      {confirmDialog}
    </div>
  )
}
