"use client"

import { useState, useTransition } from "react"
import { Pencil, Plus, Trash2 } from "lucide-react"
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
import { saveVehicleType, deleteVehicleType } from "@/app/admin/(dashboard)/prestations/actions"

type VehicleType = {
  id: number
  name: string
  description: string | null
  examples: string | null
  active: boolean
}

/** Refus du serveur reformulé : ce qui s'est passé + quoi faire. */
export function vehicleErrorMessage(error?: string): string {
  if (error === "Le nom est requis.") return "Le nom est vide : saisissez un nom puis enregistrez."
  return error ?? "Le type de véhicule n'a pas été enregistré. Vérifiez les champs puis réessayez."
}

export function VehicleTypesManager({ vehicleTypes }: { vehicleTypes: VehicleType[] }) {
  const [editing, setEditing] = useState<VehicleType | null>(null)
  const [open, setOpen] = useState(false)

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
          <Plus className="mr-1 h-4 w-4" /> Nouveau type
        </Button>
      </div>

      <div className="space-y-2">
        {vehicleTypes.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Aucun type de véhicule pour le moment. Touchez « Nouveau type » pour ajouter le premier.
          </p>
        )}
        {vehicleTypes.map((v) => (
          <div
            key={v.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                {v.name}
                {!v.active && <span className="ml-2 text-sm text-muted-foreground">(inactif)</span>}
              </p>
              {v.description && (
                <p className="truncate text-sm text-muted-foreground">{v.description}</p>
              )}
            </div>
            <div className="flex shrink-0 justify-end gap-1">
              <Button
                variant="outline"
                className="h-11 px-3"
                aria-label={`Modifier ${v.name}`}
                onClick={() => {
                  setEditing(v)
                  setOpen(true)
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Modifier
              </Button>
              <DeleteBtn id={v.id} name={v.name} />
            </div>
          </div>
        ))}
      </div>

      <VehicleDialog open={open} onOpenChange={setOpen} vehicle={editing} />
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
          const ok = await ask({
            title: `Supprimer le type « ${name} » ?`,
            description: "Les tarifs associés seront supprimés.",
          })
          if (!ok) return
          startTransition(async () => {
            await deleteVehicleType(id)
          })
        }}
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
      {confirmDialog}
    </>
  )
}

function VehicleDialog({
  open,
  onOpenChange,
  vehicle,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  vehicle: VehicleType | null
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function onSubmit(formData: FormData) {
    setError(null)
    startTransition(async () => {
      const res = await saveVehicleType({
        id: vehicle?.id,
        name: String(formData.get("name") || ""),
        description: String(formData.get("description") || ""),
        examples: String(formData.get("examples") || ""),
        active: formData.get("active") === "on",
      })
      if (res.ok) onOpenChange(false)
      else setError(vehicleErrorMessage(res.error))
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{vehicle ? "Modifier le type" : "Nouveau type de véhicule"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="v-name">Nom</Label>
            <Input
              id="v-name"
              name="name"
              defaultValue={vehicle?.name ?? ""}
              placeholder="Ex : SUV"
              className="h-11"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="v-desc">Description <span className="text-muted-foreground">(facultatif)</span></Label>
            <Textarea
              id="v-desc"
              name="description"
              defaultValue={vehicle?.description ?? ""}
              rows={2}
              placeholder="Ex : Véhicules surélevés de taille moyenne"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="v-examples">
              Exemples de véhicules <span className="text-muted-foreground">(facultatif)</span>
            </Label>
            <Input
              id="v-examples"
              name="examples"
              defaultValue={vehicle?.examples ?? ""}
              placeholder="Ex : 3008, Tiguan, Model Y, Q3"
              className="h-11"
            />
            <p className="text-sm text-muted-foreground">Aide le client à choisir la bonne catégorie.</p>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="v-active" name="active" defaultChecked={vehicle?.active ?? true} />
            <Label htmlFor="v-active">Actif</Label>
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
