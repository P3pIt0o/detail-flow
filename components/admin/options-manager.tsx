"use client"

import { useState, useTransition, useOptimistic } from "react"
import { OrderArrows } from "@/components/admin/order-arrows"
import { Pencil, Plus, Trash2, EyeOff } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { formatPrice, formatDuration } from "@/lib/format"
import { saveOption, deleteOption, reorderOptions } from "@/app/admin/(dashboard)/prestations/actions"

type Option = {
  id: number
  name: string
  description: string | null
  priceCents: number
  durationMin: number
  visible: boolean
}

/** Refus du serveur reformulé : ce qui s'est passé + quoi faire. */
export function optionErrorMessage(error?: string): string {
  if (error === "Le nom est requis.") return "Le nom est vide : saisissez un nom puis enregistrez."
  return error ?? "L'option n'a pas été enregistrée. Vérifiez les champs puis réessayez."
}

export function OptionsManager({ options }: { options: Option[] }) {
  const [editing, setEditing] = useState<Option | null>(null)
  const [open, setOpen] = useState(false)
  // Ordre affiché tout de suite ; revient à celui du serveur si l'enregistrement échoue.
  const [ordered, setOrdered] = useOptimistic(options)
  const [saving, startSaving] = useTransition()
  const [orderError, setOrderError] = useState<string | null>(null)

  function move(index: number, direction: -1 | 1) {
    const next = [...ordered]
    const target = index + direction
    ;[next[index], next[target]] = [next[target], next[index]]
    setOrderError(null)
    startSaving(async () => {
      setOrdered(next)
      try {
        const res = await reorderOptions(next.map((o) => o.id))
        if (!res.ok) setOrderError(res.error ?? "L'ordre n'a pas été enregistré.")
      } catch {
        setOrderError("L'ordre n'a pas été enregistré. Réessayez.")
      }
    })
  }

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      {/* Au téléphone : action principale fixée en bas, au-dessus de la barre d'onglets
          (pb-6 : le « + » central dépasse de la barre et ne doit pas la recouvrir). */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 px-4 pt-3 pb-6 backdrop-blur lg:static lg:z-auto lg:flex lg:justify-end lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <Button
          className="h-11 w-full lg:w-auto"
          onClick={() => {
            setEditing(null)
            setOpen(true)
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Nouvelle option
        </Button>
      </div>

      {ordered.length > 0 && (
        <p className="text-sm text-muted-foreground">
          L&apos;ordre ici est celui de votre page de réservation.
        </p>
      )}
      {orderError && (
        <p role="alert" className="text-sm text-destructive">
          {orderError}
        </p>
      )}

      <div className="space-y-2">
        {ordered.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Aucune option pour le moment. Touchez « Nouvelle option » pour en proposer une avec vos prestations.
          </p>
        )}
        {ordered.map((o, index) => (
          <div
            key={o.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate font-medium text-foreground">{o.name}</p>
                {!o.visible && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-sm text-muted-foreground">
                    <EyeOff className="h-3.5 w-3.5" /> Masquée
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {formatPrice(o.priceCents)}
                {o.durationMin > 0 && ` · +${formatDuration(o.durationMin)}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-1">
              <OrderArrows name={o.name} index={index} count={ordered.length} saving={saving} onMove={move} />
              <Button
                variant="outline"
                className="h-11 px-3"
                aria-label={`Modifier ${o.name}`}
                onClick={() => {
                  setEditing(o)
                  setOpen(true)
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Modifier
              </Button>
              <DeleteBtn id={o.id} name={o.name} />
            </div>
          </div>
        ))}
      </div>

      <OptionDialog open={open} onOpenChange={setOpen} option={editing} />
    </div>
  )
}

function DeleteBtn({ id, name }: { id: number; name: string }) {
  const [pending, startTransition] = useTransition()
  const [ask, confirmDialog] = useConfirm()
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-11"
        aria-label={`Supprimer ${name}`}
        disabled={pending}
        onClick={async () => {
          if (!(await ask({ title: `Supprimer l'option « ${name} » ?` }))) return
          startTransition(async () => {
            await deleteOption(id)
          })
        }}
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
      {confirmDialog}
    </>
  )
}

function OptionDialog({
  open,
  onOpenChange,
  option,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  option: Option | null
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function onSubmit(formData: FormData) {
    setError(null)
    const euros = Number.parseFloat(String(formData.get("price") || "0"))
    const durationMin = Number.parseInt(String(formData.get("duration") || "0"), 10)
    startTransition(async () => {
      const res = await saveOption({
        id: option?.id,
        name: String(formData.get("name") || ""),
        description: String(formData.get("description") || ""),
        priceCents: Math.round((Number.isFinite(euros) ? euros : 0) * 100),
        durationMin: Number.isFinite(durationMin) ? durationMin : 0,
        visible: formData.get("visible") === "on",
      })
      if (res.ok) onOpenChange(false)
      else setError(optionErrorMessage(res.error))
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{option ? "Modifier l'option" : "Nouvelle option"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="o-name">Nom</Label>
            <Input
              id="o-name"
              name="name"
              defaultValue={option?.name ?? ""}
              placeholder="Ex : Traitement des sièges cuir"
              className="h-11"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="o-desc">Description</Label>
            <Textarea
              id="o-desc"
              name="description"
              defaultValue={option?.description ?? ""}
              rows={2}
              placeholder="Ex : Nettoyage et nourrissage du cuir"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="o-price">Prix (€)</Label>
              <Input
                id="o-price"
                name="price"
                type="number"
                step="0.01"
                min="0"
                defaultValue={option ? (option.priceCents / 100).toString() : ""}
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="o-duration">Durée ajoutée (min)</Label>
              <Input
                id="o-duration"
                name="duration"
                type="number"
                min="0"
                step="5"
                defaultValue={option?.durationMin ?? 0}
                className="h-11"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="o-visible" name="visible" defaultChecked={option?.visible ?? true} />
            <Label htmlFor="o-visible">Visible sur le site</Label>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" className="h-11" disabled={pending}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
