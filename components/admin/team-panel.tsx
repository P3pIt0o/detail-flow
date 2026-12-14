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
}

const ROLE_LABEL: Record<string, string> = { OWNER: "Propriétaire", ADMIN: "Gérant", EMPLOYEE: "Collaborateur" }

export function TeamPanel({ members, invitations, currentUserId }: Props) {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(inviteMemberAction, null)

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Inviter un collaborateur</h2>
        <form action={action} className="flex flex-wrap gap-2">
          <Input
            type="email"
            name="email"
            required
            aria-label="Adresse e-mail du collaborateur"
            placeholder="prenom@exemple.fr"
            className="max-w-sm"
          />
          <Button type="submit" disabled={pending}>
            Envoyer l&apos;invitation
          </Button>
        </form>
        {state ? (
          <p className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"} role="status">
            {state.message}
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Membres</h2>
        <ul className="divide-y rounded-lg border">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 p-3">
              <div>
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
                  <Button type="submit" variant="outline" size="sm">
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
                <div>
                  <p className="font-medium">{i.email}</p>
                  <p className="text-sm text-muted-foreground">
                    Valable jusqu&apos;au {new Date(i.expiresAt).toLocaleDateString("fr-FR")}
                  </p>
                </div>
                <form action={cancelInvitationAction}>
                  <input type="hidden" name="id" value={i.id} />
                  <Button type="submit" variant="outline" size="sm">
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
