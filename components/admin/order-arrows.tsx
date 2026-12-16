import { ArrowDown, ArrowUp } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Désactivée : fond grisé à pleine opacité, pour rester lisible. */
const ARROW_CLASS = "size-11 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"

/** Flèches « Monter / Descendre » partagées par les prestations et les options. */
export function OrderArrows({
  name,
  index,
  count,
  saving,
  onMove,
}: {
  name: string
  index: number
  count: number
  saving: boolean
  onMove: (index: number, direction: -1 | 1) => void
}) {
  return (
    <>
      <Button
        variant="outline"
        size="icon"
        className={ARROW_CLASS}
        aria-label={`Monter ${name}`}
        disabled={saving || index === 0}
        onClick={() => onMove(index, -1)}
      >
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className={ARROW_CLASS}
        aria-label={`Descendre ${name}`}
        disabled={saving || index === count - 1}
        onClick={() => onMove(index, 1)}
      >
        <ArrowDown className="h-4 w-4" aria-hidden="true" />
      </Button>
    </>
  )
}
