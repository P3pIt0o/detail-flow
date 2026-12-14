"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth-client"

/** L172 — connexion par lien e-mail. Le message est le même que l'adresse ait un accès ou non. */
export function PartnerLogin({ expired }: { expired: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle")

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim()
    setState("sending")
    const { error } = await authClient.signIn
      .magicLink({ email, callbackURL: "/partenaire", errorCallbackURL: "/partenaire" })
      .catch(() => ({ error: true }))
    setState(error ? "error" : "sent")
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Espace partenaire</h1>
        <p className="mt-1 text-base text-muted-foreground">Recevez votre lien de connexion par e-mail.</p>
      </div>
      {expired && state === "idle" ? (
        <p role="alert" className="text-sm text-foreground">
          Ce lien a expiré ou a déjà servi. Demandez-en un nouveau ci-dessous.
        </p>
      ) : null}
      {state === "sent" ? (
        <p role="status" className="rounded-xl border border-border bg-card p-4 text-base text-foreground">
          Si cette adresse dispose d&apos;un accès partenaire, un lien de connexion vient de vous être envoyé. Pensez à
          regarder dans les courriers indésirables.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="partner-email">Votre adresse e-mail</Label>
            <Input
              id="partner-email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              className="min-h-12 text-base"
            />
          </div>
          {state === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              Le lien n&apos;a pas pu être demandé. Patientez une minute puis réessayez.
            </p>
          ) : null}
          <Button type="submit" className="min-h-12 text-base" disabled={state === "sending"}>
            Recevoir mon lien
          </Button>
        </form>
      )}
    </div>
  )
}
