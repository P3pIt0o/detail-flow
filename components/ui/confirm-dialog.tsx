"use client"

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

/**
 * L106 (repris de GroomFlow L185/L215) — dialogue de confirmation unique de l'admin :
 * suppressions, annulations et réinitialisations enregistrées aussitôt.
 * Rien ne se passe tant que le bouton rouge n'est pas touché.
 */

/** Logique pure (testable sans navigateur) : la confirmation ne part qu'une fois, même en cas de double touche. */
export function confirmHandlers(
  onConfirm: () => void,
  onOpenChange: (open: boolean) => void,
  fired: { current: boolean },
) {
  return {
    confirm() {
      if (fired.current) return
      fired.current = true
      // Réponse d'abord, fermeture ensuite : la fermeture ne vaut alors plus « non ».
      onConfirm()
      onOpenChange(false)
    },
    cancel() {
      onOpenChange(false)
    },
  }
}

export type ConfirmOptions = {
  title: string
  description?: string
  /** Libellé du bouton rouge (par défaut « Supprimer »). */
  confirmLabel?: string
  /** Libellé du bouton de retour (par défaut « Retour »). */
  cancelLabel?: string
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Supprimer",
  cancelLabel = "Retour",
  onConfirm,
}: ConfirmOptions & {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  const fired = React.useRef(false)
  // Une nouvelle ouverture réarme la confirmation.
  React.useEffect(() => {
    if (open) fired.current = false
  }, [open])
  const h = confirmHandlers(onConfirm, onOpenChange, fired)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} initialFocus={cancelRef} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold leading-snug">{title}</DialogTitle>
          {description ? <DialogDescription className="text-sm">{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="destructive" className="min-h-11" onClick={h.confirm}>
            {confirmLabel}
          </Button>
          <Button ref={cancelRef} type="button" variant="outline" className="min-h-11" onClick={h.cancel}>
            {cancelLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * `const [ask, confirmDialog] = useConfirm()` puis `if (!(await ask({ title }))) return`.
 * Rendre `{confirmDialog}` une fois dans le composant. Fermer ou « Retour » répond `false`.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, React.ReactNode] {
  const [state, setState] = React.useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null)
  const [open, setOpen] = React.useState(false)
  const answered = React.useRef(false)

  const ask = React.useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        answered.current = false
        setState({ options, resolve })
        setOpen(true)
      }),
    [],
  )

  const dialog = state ? (
    <ConfirmDialog
      {...state.options}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next && !answered.current) {
          answered.current = true
          state.resolve(false)
        }
      }}
      onConfirm={() => {
        answered.current = true
        state.resolve(true)
      }}
    />
  ) : null

  return [ask, dialog]
}
