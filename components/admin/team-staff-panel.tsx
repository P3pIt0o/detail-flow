"use client"

import { useActionState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  addStaffAction,
  changeBookingStaffAction,
  linkStaffAccountAction,
  addStaffTimeOffAction,
  removeStaffTimeOffAction,
  saveStaffHoursAction,
  saveStaffServicesAction,
  setStaffActiveAction,
  type TeamActionState,
} from "@/app/admin/(dashboard)/equipe/actions"

/* L94 — Agendas : collaborateurs-planning, horaires propres, absences, compétences. Réservé gérant (revérifié serveur). */

export type StaffView = {
  id: number
  name: string
  userId: string | null
  active: boolean
  hours: { dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string }[]
  timeOff: { id: number; startDate: string; endDate: string; startTime: string | null; endTime: string | null }[]
  serviceIds: number[]
}
type Props = {
  staff: StaffView[]
  services: { id: number; name: string }[]
  /** Comptes de l'équipe (L93) pouvant être liés à un agenda. */
  accounts: { userId: string; name: string }[]
}

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"]
const ORDER = [1, 2, 3, 4, 5, 6, 0]

const frDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

export function absenceLabel(o: StaffView["timeOff"][number]): string {
  const days = o.startDate === o.endDate ? frDate(o.startDate) : `du ${frDate(o.startDate)} au ${frDate(o.endDate)}`
  return days + (o.startTime && o.endTime ? ` · ${o.startTime}–${o.endTime}` : " · journée entière")
}

/** Résumé affiché quand le bloc d'un collaborateur est replié. */
export function staffSummary(s: StaffView, services: Props["services"]): string {
  const hours = ORDER.flatMap((d) => {
    const h = s.hours.find((x) => x.dayOfWeek === d)
    return h ? [`${DAYS[d].slice(0, 3).toLowerCase()}. ${h.isOpen ? `${h.openTime}–${h.closeTime}` : "repos"}`] : []
  })
  const names = services.filter((sv) => s.serviceIds.includes(sv.id)).map((sv) => sv.name)
  return [
    hours.length ? `horaires : ${hours.join(", ")}` : "horaires de l'entreprise",
    ...(s.timeOff.length ? [`absences : ${s.timeOff.map(absenceLabel).join(" ; ")}`] : []),
    `prestations : ${names.length ? names.join(", ") : "toutes"}`,
  ].join(" · ")
}

function Form({ action, children, className }: { action: (p: TeamActionState, f: FormData) => Promise<TeamActionState>; children: ReactNode; className?: string }) {
  const [state, act, pending] = useActionState<TeamActionState, FormData>(action, null)
  return (
    <form action={act} className={className} aria-busy={pending}>
      {children}
      {state ? (
        <p role="status" className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}>
          {state.message}
        </p>
      ) : null}
    </form>
  )
}

export function TeamStaffPanel({ staff, services, accounts }: Props) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Agendas</h2>
        <p className="text-sm text-muted-foreground">
          Chaque collaborateur a son agenda. Sans horaires propres, il suit ceux de l&apos;entreprise ; sans compétences cochées, il
          peut réaliser toutes les prestations. Un créneau reste proposé tant qu&apos;un collaborateur est libre.
        </p>
        <p className="mt-1 text-sm font-medium text-foreground">
          Dès le premier agenda, seules les personnes ayant un agenda reçoivent des rendez-vous : créez aussi le vôtre.
        </p>
      </div>

      <Form action={addStaffAction} className="flex flex-wrap items-center gap-2">
        <Input name="displayName" required maxLength={60} placeholder="Nom affiché" aria-label="Nom affiché" className="h-11 max-w-xs" />
        <select name="userId" aria-label="Compte à lier" className="h-11 rounded-md border border-input bg-background px-2 text-sm" defaultValue="">
          <option value="">Sans compte</option>
          {accounts.map((a) => (
            <option key={a.userId} value={a.userId}>
              {a.name}
            </option>
          ))}
        </select>
        <Button type="submit" className="h-11">Ajouter un collaborateur au planning</Button>
      </Form>

      {staff.map((s) => (
        <div key={s.id} className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              {s.name} {s.active ? "" : "(désactivé)"}
            </p>
            <Form action={linkStaffAccountAction} className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name="staffId" value={s.id} />
              <select name="userId" aria-label={`Compte lié à ${s.name}`} defaultValue={s.userId ?? ""} className="h-11 rounded-md border border-input bg-background px-2 text-sm">
                <option value="">Sans compte</option>
                {accounts.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.name}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="outline" size="sm" className="h-11">
                Lier un compte
              </Button>
            </Form>
          </div>
          <details>
          <summary className="min-h-11 cursor-pointer text-xs text-muted-foreground">{staffSummary(s, services)}</summary>
          <div className="mt-3 space-y-5">
            <Form action={setStaffActiveAction}>
              <input type="hidden" name="staffId" value={s.id} />
              <input type="hidden" name="active" value={s.active ? "0" : "1"} />
              <Button type="submit" variant="outline" size="sm">
                {s.active ? "Désactiver" : "Réactiver"}
              </Button>
            </Form>

            <Form action={saveStaffHoursAction} className="space-y-2">
              <input type="hidden" name="staffId" value={s.id} />
              <h3 className="text-sm font-semibold">Horaires propres</h3>
              {ORDER.map((d) => {
                const h = s.hours.find((x) => x.dayOfWeek === d)
                return (
                  <div key={d} className="flex flex-wrap items-center gap-2 text-sm">
                    <label className="flex w-40 items-center gap-2">
                      <input type="checkbox" name={"custom" + d} value="1" defaultChecked={Boolean(h)} /> {DAYS[d]}
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" name={"open" + d} value="1" defaultChecked={h ? h.isOpen : true} /> travaille
                    </label>
                    <Input type="time" name={"from" + d} defaultValue={h?.isOpen ? h.openTime : "09:00"} className="w-28" />
                    <Input type="time" name={"to" + d} defaultValue={h?.isOpen ? h.closeTime : "18:00"} className="w-28" />
                  </div>
                )
              })}
              <p className="text-xs text-muted-foreground">Jour non coché : horaires de l&apos;entreprise.</p>
              <Button type="submit" size="sm">
                Enregistrer les horaires
              </Button>
            </Form>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Absences</h3>
              {s.timeOff.map((o) => (
                <Form key={o.id} action={removeStaffTimeOffAction} className="flex items-center gap-2 text-sm">
                  <input type="hidden" name="id" value={o.id} />
                  <span>{absenceLabel(o)}</span>
                  <Button type="submit" variant="outline" size="sm">
                    Retirer
                  </Button>
                </Form>
              ))}
              <Form action={addStaffTimeOffAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="staffId" value={s.id} />
                <Input type="date" name="startDate" required className="w-40" />
                <Input type="date" name="endDate" className="w-40" />
                <Input type="time" name="startTime" className="w-28" />
                <Input type="time" name="endTime" className="w-28" />
                <Button type="submit" size="sm">
                  Ajouter l&apos;absence
                </Button>
              </Form>
              <p className="text-xs text-muted-foreground">Sans heures : journée entière. Fin de période facultative.</p>
            </div>

            <Form action={saveStaffServicesAction} className="space-y-2">
              <input type="hidden" name="staffId" value={s.id} />
              <h3 className="text-sm font-semibold">Compétences</h3>
              <div className="flex flex-wrap gap-3 text-sm">
                {services.map((sv) => (
                  <label key={sv.id} className="flex items-center gap-1">
                    <input type="checkbox" name="serviceId" value={sv.id} defaultChecked={s.serviceIds.includes(sv.id)} /> {sv.name}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Aucune case cochée : toutes les prestations.</p>
              <Button type="submit" size="sm">
                Enregistrer les compétences
              </Button>
            </Form>
          </div>
          </details>
        </div>
      ))}
    </section>
  )
}

/** Changement de collaborateur d'un rendez-vous (gérant) — le serveur revérifie droit, tenant, compétence et disponibilité. */
export function BookingStaffForm({ bookingId, staff, currentId }: { bookingId: number; staff: { id: number; name: string }[]; currentId: number | null }) {
  // Agenda désactivé ou aucun : « Sans attribution », jamais le premier de la liste.
  const assigned = staff.some((m) => m.id === currentId) ? currentId : null
  return (
    <Form action={changeBookingStaffAction} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="bookingId" value={bookingId} />
      <label htmlFor="booking-staff" className="text-muted-foreground">
        Changer de collaborateur
      </label>
      <select id="booking-staff" name="staffId" defaultValue={assigned ?? ""} className="h-11 rounded-md border border-input bg-background px-2 text-sm" required>
        {assigned == null && <option value="">Sans attribution</option>}
        {staff.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="outline" className="h-11">
        Changer
      </Button>
    </Form>
  )
}
