import { CalendarClock, Mail, Send, Star, Camera, type LucideIcon } from "lucide-react"
import type { WeekDoneKey, WeekDoneView } from "@/lib/flow/week-done"

const ICON: Record<WeekDoneKey, { icon: LucideIcon; color: string }> = {
  reviews: { icon: Star, color: "bg-sky-500/15 text-sky-500" },
  followups: { icon: Send, color: "bg-violet-500/15 text-violet-500" },
  emails: { icon: Mail, color: "bg-indigo-500/15 text-indigo-500" },
  rain: { icon: CalendarClock, color: "bg-sky-500/15 text-sky-500" },
  posts: { icon: Camera, color: "bg-fuchsia-500/15 text-fuchsia-500" },
}

/** L151 — « Cette semaine » : jusqu'à 3 tuiles chiffrées (vraies données). Absentes si tout est à zéro. */
export function FlowWeekTiles({ view, title }: { view: WeekDoneView | null; title: string }) {
  if (!view) return null
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <ul className="grid grid-cols-3 gap-2">
        {view.tiles.map((t) => {
          const { icon: Icon, color } = ICON[t.key]
          return (
            <li key={t.key} className="flex flex-col items-start gap-1 rounded-2xl border border-border bg-card p-3">
              <span className={`inline-flex size-9 items-center justify-center rounded-lg ${color}`}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="text-2xl font-bold tabular-nums text-foreground">{t.value}</span>
              <span className="text-sm text-muted-foreground">{t.label}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
