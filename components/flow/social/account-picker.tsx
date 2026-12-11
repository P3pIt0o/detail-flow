"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { chooseInstagramAccountAction } from "@/app/admin/(dashboard)/flow/instagram/actions"
import { PICK_TEXT, PICK_TITLE } from "@/lib/flow/social/messages"

/**
 * L133 — « Quel compte Instagram relier ? » (connexion Facebook avec plusieurs comptes reliés).
 * Un tap = compte relié. Seuls les noms des comptes sont reçus ici, jamais de jeton.
 */
export function AccountPicker({
  accounts,
  doneHref,
  cancelHref,
}: {
  accounts: { id: string; username: string }[]
  doneHref: string
  cancelHref: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [chosen, setChosen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function choose(id: string) {
    setError(null)
    setChosen(id)
    start(async () => {
      const res = await chooseInstagramAccountAction(id)
      if (!res.ok) {
        setError(res.error)
        setChosen(null)
        return
      }
      router.replace(doneHref)
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold text-foreground">{PICK_TITLE}</h1>
      <p className="text-sm text-muted-foreground">{PICK_TEXT}</p>
      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {accounts.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              disabled={pending}
              onClick={() => choose(a.id)}
              className="flex min-h-[60px] w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-left text-base font-semibold text-foreground disabled:opacity-60"
            >
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#f58529] via-[#dd2a7b] to-[#8134af] text-sm text-white"
              >
                {a.username.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate">@{a.username}</span>
              <span className="text-muted-foreground">{pending && chosen === a.id ? "Connexion…" : "›"}</span>
            </button>
          </li>
        ))}
      </ul>
      <Link href={cancelHref} className="text-center text-sm text-muted-foreground underline">
        Annuler
      </Link>
    </div>
  )
}
