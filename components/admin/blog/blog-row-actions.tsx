"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { deleteBlogPost, publishBlogPost, unpublishBlogPost } from "@/app/admin/(dashboard)/blog/actions"

export function BlogRowActions({ id, published }: { id: number; published: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [ask, confirmDialog] = useConfirm()
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(r.error ?? "Action impossible.")
      else router.refresh()
    })
  const btn = "min-h-9 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={btn} disabled={pending} onClick={() => run(() => (published ? unpublishBlogPost(id) : publishBlogPost(id)))}>
        {published ? "Dépublier" : "Publier"}
      </button>
      <button
        className={`${btn} text-destructive`}
        disabled={pending}
        onClick={async () => {
          if (await ask({ title: "Supprimer définitivement cet article ?" })) run(() => deleteBlogPost(id))
        }}
      >
        Supprimer
      </button>
      {error && <span className="text-xs text-destructive">{error}</span>}
      {confirmDialog}
    </div>
  )
}
