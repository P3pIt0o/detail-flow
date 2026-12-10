"use client"

import { useState, useTransition, useRef, useOptimistic } from "react"
import Image from "next/image"
import { upload } from "@vercel/blob/client"
import { Pencil, Plus, Trash2, EyeOff, Upload, Loader2, ArrowUp, ArrowDown } from "lucide-react"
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
import { saveService, deleteService, reorderServices } from "@/app/admin/(dashboard)/prestations/actions"
import { resolveServiceImageSrc, serviceImagePrefix } from "@/lib/service-image"
import { ServiceHighlightBadge } from "@/components/service-highlight-badge"
import { HIGHLIGHT_SELECT_OPTIONS, HIGHLIGHT_LABEL_MAX, type HighlightKind } from "@/lib/services/highlight"

const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"])
const MAX_IMAGE_BYTES = 6 * 1024 * 1024 // 6 Mo

type Service = {
  id: number
  name: string
  description: string | null
  categoryId: number | null
  image: string | null
  basePriceCents: number
  durationMin: number
  visible: boolean
  highlightKind: string | null
  highlightLabel: string | null
}

/** Refus du serveur reformulé : ce qui s'est passé + quoi faire. */
export function serviceErrorMessage(error?: string): string {
  if (error === "Le nom est requis.") return "Le nom est vide : saisissez un nom puis enregistrez."
  if (error === "Prestation introuvable.") return "Cette prestation n'existe plus : rechargez la page."
  return error ?? "La prestation n'a pas été enregistrée. Vérifiez les champs puis réessayez."
}

export function ServicesManager({
  services,
  companyId,
  slug,
}: {
  services: Service[]
  companyId: number
  slug: string
}) {
  const [editing, setEditing] = useState<Service | null>(null)
  const [open, setOpen] = useState(false)
  // Ordre affiché tout de suite ; revient à celui du serveur si l'enregistrement échoue.
  const [ordered, setOrdered] = useOptimistic(services)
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
        const res = await reorderServices(next.map((s) => s.id))
        if (!res.ok) setOrderError(res.error ?? "L'ordre n'a pas été enregistré.")
      } catch {
        setOrderError("L'ordre n'a pas été enregistré. Réessayez.")
      }
    })
  }

  function openNew() {
    setEditing(null)
    setOpen(true)
  }
  function openEdit(s: Service) {
    setEditing(s)
    setOpen(true)
  }

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      {/* Au téléphone : action principale fixée en bas, au-dessus de la barre d'onglets
          (pb-6 : le « + » central dépasse de la barre et ne doit pas la recouvrir). */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 px-4 pt-3 pb-6 backdrop-blur lg:static lg:z-auto lg:flex lg:justify-end lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <Button className="h-11 w-full lg:w-auto" onClick={openNew}>
          <Plus className="mr-1 h-4 w-4" /> Nouvelle prestation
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
        {ordered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Aucune prestation pour le moment. Touchez « Nouvelle prestation » pour créer la première.
          </p>
        ) : (
          ordered.map((s, index) => (
            <div
              key={s.id}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate font-medium text-foreground">{s.name}</p>
                  <ServiceHighlightBadge kind={s.highlightKind} label={s.highlightLabel} />
                  {!s.visible && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-sm text-muted-foreground">
                      <EyeOff className="h-3.5 w-3.5" /> Masquée
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  À partir de {formatPrice(s.basePriceCents)} · {formatDuration(s.durationMin)}
                </p>
              </div>
              <div className="flex shrink-0 items-center justify-end gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Monter ${s.name}`}
                  disabled={saving || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Descendre ${s.name}`}
                  disabled={saving || index === ordered.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  className="h-11 px-3"
                  onClick={() => openEdit(s)}
                  aria-label={`Modifier ${s.name}`}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Modifier
                </Button>
                <DeleteButton id={s.id} name={s.name} />
              </div>
            </div>
          ))
        )}
      </div>

      <ServiceDialog
        key={editing?.id ?? "new"}
        open={open}
        onOpenChange={setOpen}
        service={editing}
        companyId={companyId}
        slug={slug}
      />
    </div>
  )
}

function DeleteButton({ id, name }: { id: number; name: string }) {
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
            title: `Supprimer la prestation « ${name} » ?`,
            description: "Les tarifs associés seront aussi supprimés.",
          })
          if (!ok) return
          startTransition(() => {
            void deleteService(id)
          })
        }}
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
      {confirmDialog}
    </>
  )
}

function ImageField({
  value,
  onChange,
  companyId,
  slug,
}: {
  value: string | null
  onChange: (v: string | null) => void
  companyId: number
  slug: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  async function handleFile(file: File) {
    setUploadError(null)
    if (!ALLOWED_TYPES.has(file.type)) {
      setUploadError("Ce format n'est pas accepté. Choisissez une image JPG, PNG ou WEBP.")
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError("Cette image est trop lourde (6 Mo maximum). Choisissez une image plus légère.")
      return
    }
    setUploading(true)
    try {
      // Upload DIRECT navigateur → Blob PRIVÉ (le binaire ne passe pas par le
      // serveur : aucune limite de corps). Le pathname est préfixé par
      // l'entreprise ; on stocke le PATHNAME (pas l'URL), servi via
      // /api/service-image comme la galerie.
      const ext = file.name.split(".").pop()?.toLowerCase() || "png"
      const result = await upload(
        `${serviceImagePrefix(companyId)}service-${Date.now()}.${ext}`,
        file,
        { access: "private", handleUploadUrl: "/api/admin/service-image" },
      )
      onChange(result.pathname)
    } catch (error) {
      console.error(error)
      setUploadError("L'image n'a pas été envoyée. Vérifiez votre connexion puis réessayez.")
    } finally {
      setUploading(false)
    }
  }

  // Aperçu : un pathname Blob privé est affiché via la route sécurisée.
  const previewSrc = resolveServiceImageSrc(value, slug) || "/services/default.png"

  return (
    <div className="space-y-1.5">
      <Label>Image de la prestation</Label>
      <div className="flex items-center gap-3">
        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
          <Image
            src={previewSrc}
            alt="Aperçu de la prestation"
            fill
            className="object-cover"
            sizes="96px"
            unoptimized={previewSrc.startsWith("/api/service-image")}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Upload className="mr-1 h-4 w-4" />
            )}
            {value ? "Remplacer" : "Téléverser"}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              disabled={uploading}
              onClick={() => onChange(null)}
            >
              <Trash2 className="mr-1 h-4 w-4 text-destructive" />
              Retirer
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleFile(file)
          e.target.value = ""
        }}
      />
      <p className="text-sm text-muted-foreground">
        {value ? "Image personnalisée active." : "Aucune image : l'image par défaut sera utilisée."}
      </p>
      {uploadError && <p className="text-sm text-destructive">{uploadError}</p>}
    </div>
  )
}

function ServiceDialog({
  open,
  onOpenChange,
  service,
  companyId,
  slug,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  service: Service | null
  companyId: number
  slug: string
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // `key` sur le dialogue (voir plus bas) réinitialise cet état à chaque
  // ouverture, donc l'image de départ correspond toujours à la prestation.
  const [image, setImage] = useState<string | null>(service?.image ?? null)
  // Badge « Mise en avant » : type + libellé custom, initialisés depuis la
  // prestation. "none" = aucun badge (défaut, jamais ajouté implicitement).
  const initialKind = (service?.highlightKind as HighlightKind | null) ?? null
  const [highlightKind, setHighlightKind] = useState<HighlightKind | "none">(initialKind ?? "none")
  const [highlightLabel, setHighlightLabel] = useState<string>(service?.highlightLabel ?? "")

  function onSubmit(formData: FormData) {
    setError(null)
    const name = String(formData.get("name") || "")
    const description = String(formData.get("description") || "")
    const euros = Number.parseFloat(String(formData.get("price") || "0"))
    const durationMin = Number.parseInt(String(formData.get("duration") || "0"), 10)
    const visible = formData.get("visible") === "on"

    startTransition(async () => {
      const res = await saveService({
        id: service?.id,
        name,
        description,
        categoryId: service?.categoryId ?? null,
        basePriceCents: Math.round((Number.isFinite(euros) ? euros : 0) * 100),
        durationMin: Number.isFinite(durationMin) ? durationMin : 0,
        visible,
        image,
        // "none" => null (aucun badge). Le libellé n'est envoyé que pour custom.
        highlightKind: highlightKind === "none" ? null : highlightKind,
        highlightLabel: highlightKind === "custom" ? highlightLabel : null,
      })
      if (res.ok) onOpenChange(false)
      else setError(serviceErrorMessage(res.error))
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{service ? "Modifier la prestation" : "Nouvelle prestation"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Nom</Label>
            <Input
              id="name"
              name="name"
              defaultValue={service?.name ?? ""}
              placeholder="Ex : Lavage complet intérieur"
              className="h-11"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              defaultValue={service?.description ?? ""}
              rows={2}
              placeholder="Ex : Aspiration, sièges, plastiques et vitres intérieures"
            />
          </div>
          <ImageField value={image} onChange={setImage} companyId={companyId} slug={slug} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="price">Prix de base (€)</Label>
              <Input
                id="price"
                name="price"
                type="number"
                step="0.01"
                min="0"
                defaultValue={service ? (service.basePriceCents / 100).toString() : ""}
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="duration">Durée (min)</Label>
              <Input
                id="duration"
                name="duration"
                type="number"
                min="0"
                step="5"
                defaultValue={service?.durationMin ?? 60}
                className="h-11"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="visible" name="visible" defaultChecked={service?.visible ?? true} />
            <Label htmlFor="visible">Visible sur le site</Label>
          </div>

          {/* Badge « Mise en avant » — facultatif, aucun par défaut. */}
          <div className="space-y-1.5 rounded-lg border border-border p-3">
            <Label htmlFor="highlightKind">Mise en avant</Label>
            <select
              id="highlightKind"
              value={highlightKind}
              onChange={(e) => setHighlightKind(e.target.value as HighlightKind | "none")}
              className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              {HIGHLIGHT_SELECT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>

            {highlightKind === "custom" && (
              <Input
                aria-label="Libellé personnalisé du badge"
                className="h-11"
                value={highlightLabel}
                maxLength={HIGHLIGHT_LABEL_MAX}
                onChange={(e) => setHighlightLabel(e.target.value)}
                placeholder="Ex : Offre du moment"
              />
            )}

            {/* Aperçu du badge tel qu'il apparaîtra sur le site. */}
            {highlightKind !== "none" && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-sm text-muted-foreground">Aperçu :</span>
                <ServiceHighlightBadge
                  kind={highlightKind}
                  label={highlightKind === "custom" ? highlightLabel : null}
                />
              </div>
            )}

            <p className="text-sm text-muted-foreground">
              Libellé choisi manuellement ; veillez à ce qu&apos;il corresponde à votre activité.
            </p>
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
