"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  cancelInvitationAction,
  inviteMemberAction,
  removeMemberAction,
  type TeamActionState,
} from "@/app/admin/(dashboard)/equipe/actions"

type Props = {
  members: { userId: string; name: string; email: string; role: string }[]
  invitations: { id: number; email: string; expiresAt: string }[]
  currentUserId: string
  canInvite: boolean
  /** Places de l'équipe, propriétaire compris ; null = sans limite. */
  limit: number | null
}

const ROLE_LABEL: Record<string, string> = { OWNER: "Gérant", ADMIN: "Gérant", EMPLOYEE: "Collaborateur" }

export function TeamPanel({ members, invitations, currentUserId, canInvite, limit }: Props) {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(inviteMemberAction, null)
  // Même compte que le serveur : membres + invitations en attente.
  const used = members.length + invitations.length
  const full = limit !== null && used >= limit

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Inviter un collaborateur</h2>
        </div>
        {canInvite ? (
          <>
            <p className="text-sm text-muted-foreground">
              Rôle Collaborateur : agenda, rendez-vous, fiches clients en lecture, fin de visite et encaissement. Aucun
              accès aux réglages, à l&apos;abonnement, aux factures globales ni aux statistiques.
            </p>
            <form action={action} className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                name="email"
                required
                disabled={full}
                aria-label="Adresse e-mail du collaborateur"
                placeholder="prenom@exemple.fr"
                className="min-h-11 sm:max-w-sm"
              />
              <Button type="submit" disabled={pending || full} className="min-h-11">
                Envoyer l&apos;invitation
              </Button>
            </form>
            <p className="text-sm text-muted-foreground">
              {full
                ? "Limite de votre licence atteinte. Retirez un membre ou annulez une invitation pour inviter."
                : "Le lien envoyé est valable 7 jours et ne sert qu'une fois."}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Les comptes collaborateurs ne sont pas inclus dans votre formule. Vous pouvez toujours retirer un membre.
          </p>
        )}
        {state ? (
          <p className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"} role="status">
            {state.message}
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Membres</h2>
          {limit !== null ? (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium text-foreground">
              {used} / {limit} places
            </span>
          ) : null}
        </div>
        <ul className="divide-y rounded-lg border">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0 break-words">
                <p className="font-medium">{m.name || m.email}</p>
                <p className="text-sm text-muted-foreground">
                  {m.email} · {ROLE_LABEL[m.role] ?? m.role}
                </p>
              </div>
              {m.role === "EMPLOYEE" && m.userId !== currentUserId ? (
                <form
                  action={removeMemberAction}
                  onSubmit={(e) => {
                    if (!window.confirm(`Retirer ${m.name || m.email} ? Son accès sera coupé immédiatement.`)) e.preventDefault()
                  }}
                >
                  <input type="hidden" name="userId" value={m.userId} />
                  <Button type="submit" variant="outline" size="sm" className="min-h-11">
                    Retirer
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {invitations.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Invitations en attente</h2>
          <ul className="divide-y rounded-lg border">
            {invitations.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0 flex-1 break-words">
                  <p className="font-medium">{i.email}</p>
                  <p className="text-sm text-muted-foreground">
                    Invitation envoyée —{" "}
                    {(() => {
                      const days = Math.ceil((new Date(i.expiresAt).getTime() - Date.now()) / 86_400_000)
                      return days > 1 ? `expire dans ${days} jours` : "expire aujourd'hui ou demain"
                    })()}
                  </p>
                </div>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">En attente</span>
                <form action={cancelInvitationAction}>
                  <input type="hidden" name="id" value={i.id} />
                  <Button type="submit" variant="outline" size="sm" className="min-h-11">
                    Annuler
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
