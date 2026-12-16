import { Lightbulb } from "lucide-react"
import { CONSEILS_SOURCE_NOTE } from "@/lib/prospection/conseils"

/** L121 — conseil de terrain (retour de detailers, jamais présenté comme une garantie). */
export function TipCard({ title = "Conseil de terrain", text, className }: { title?: string; text: string; className?: string }) {
  return (
    <aside className={`rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm ${className ?? ""}`}>
      <p className="flex items-center gap-2 font-semibold text-foreground">
        <Lightbulb className="size-4 text-primary" aria-hidden="true" />
        {title}
      </p>
      <p className="mt-1 text-foreground">{text}</p>
      <p className="mt-1 text-xs text-muted-foreground">{CONSEILS_SOURCE_NOTE}</p>
    </aside>
  )
}
